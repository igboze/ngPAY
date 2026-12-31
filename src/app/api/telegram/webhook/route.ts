import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { handleTelegramInput, sendTelegramApi } from "@/lib/telegram-bot";
import { resolveSimulatorSession } from "@/lib/telegram-wallet";
import { humanizeError } from "@/lib/human-errors";
import {
  crossSiteRefusal,
  enforceRateLimit,
  envLimit,
  isCrossSiteBrowserRequest,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

interface TelegramUpdate {
  update_id?: number;
  simulate?: boolean;
  input?: string;
  /** Server-issued simulator token (see telegram-wallet.ts). */
  simToken?: string;
  /** Legacy client-chosen id. IGNORED — never an identity. */
  sessionId?: string;
  message?: {
    from?: { id: number; username?: string };
    chat?: { id: number };
    text?: string;
  };
  callback_query?: {
    id: string;
    from?: { id: number; username?: string };
    data?: string;
    message?: { chat?: { id: number } };
  };
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "ngPAY Orbit Telegram Bot & Mini App Webhook",
    configured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as TelegramUpdate;
    const origin = req.nextUrl.origin;

    // 1. Interactive Bot Simulator mode (used by `/telegram` UI).
    // Identity is server-bound: the client presents only the opaque,
    // signed, expiring token we issued it. A client-supplied sessionId
    // is never trusted — previously it was used verbatim as the user
    // id, so anyone could impersonate any Telegram user (and reach
    // their demo wallet) by sending that user's numeric id. A missing
    // or invalid token starts a fresh practice session instead.
    if (body.simulate && typeof body.input === "string") {
      // Global limiter, fail-closed (bug M1): simulator commands can
      // trigger practice payments, so it never runs unthrottled.
      if (isCrossSiteBrowserRequest(req)) return crossSiteRefusal();
      const limited = await enforceRateLimit({
        scope: "telegram-simulator",
        key: requestClientKey(req),
        limit: envLimit("TELEGRAM_SIMULATOR_RATE_LIMIT_PER_MINUTE", 20),
        fail: "closed",
        hostname: requestHostname(req),
      });
      const refusal = rateLimitRefusal(limited, {
        ok: false,
        code: limited.status === 503 ? "RATE_LIMITER_UNAVAILABLE" : "RATE_LIMITED",
        error:
          limited.status === 503
            ? "The bot preview is briefly unavailable while we check request limits."
            : "Too many bot preview messages in the last minute.",
        nextStep: `Wait ${limited.retryAfterSeconds}s and try again.`,
      });
      if (refusal) return refusal;
      let session;
      try {
        session = resolveSimulatorSession({
          simToken: body.simToken,
          sessionId: body.sessionId,
        });
      } catch {
        // No server secret configured: fail closed rather than fall
        // back to a client-chosen or shared identity.
        return NextResponse.json(
          {
            code: "SIMULATOR_NOT_CONFIGURED",
            error:
              "The practice chat isn't available right now. Nothing was sent — please try again later, or open ngPAY Orbit in Telegram.",
          },
          { status: 503 }
        );
      }
      const reply = await handleTelegramInput({
        input: body.input,
        baseUrl: origin,
        userId: session.userId,
      });
      return NextResponse.json({
        ok: true,
        simulated: true,
        simToken: session.simToken,
        reply,
      });
    }

    // 2. Live Telegram Bot API Webhook mode. The secret is what proves
    // an update really came from Telegram for that user id, so in
    // production a missing secret fails closed instead of accepting
    // forged updates that impersonate any Telegram user.
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!expectedSecret && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Webhook secret is not configured" },
        { status: 503 }
      );
    }
    if (expectedSecret) {
      const provided = req.headers.get("x-telegram-bot-api-secret-token") || "";
      const a = Buffer.from(provided);
      const b = Buffer.from(expectedSecret);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return NextResponse.json(
          { error: "Invalid webhook secret" },
          { status: 401 }
        );
      }
    }

    let chatId: number | undefined;
    let userId: number | undefined;
    let inputText: string | undefined;

    if (body.callback_query) {
      chatId = body.callback_query.message?.chat?.id;
      userId = body.callback_query.from?.id ?? chatId;
      inputText = body.callback_query.data;
      await sendTelegramApi("answerCallbackQuery", {
        callback_query_id: body.callback_query.id,
      });
    } else if (body.message?.text) {
      chatId = body.message.chat?.id;
      userId = body.message.from?.id ?? chatId;
      inputText = body.message.text;
    }

    if (!chatId || !inputText) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    // Real webhook: per-user global limit, fail-open (dropping
    // Telegram updates on a limiter outage is worse than a soft
    // limit; the webhook secret above is the real gate). Over-limit
    // updates are acked and dropped so Telegram does not retry-storm.
    const limited = await enforceRateLimit({
      scope: "telegram-webhook",
      key: `tg:${userId ?? chatId}`,
      limit: envLimit("TELEGRAM_WEBHOOK_RATE_LIMIT_PER_MINUTE", 60),
      fail: "open",
      hostname: requestHostname(req),
    });
    if (!limited.allowed) {
      console.warn(`[ngpay] telegram webhook rate-limited user ${userId ?? chatId}`);
      return NextResponse.json({ ok: true, ignored: true, rateLimited: true });
    }

    const reply = await handleTelegramInput({
      input: inputText,
      baseUrl: origin,
      userId: userId ?? chatId,
    });

    const sendRes = await sendTelegramApi("sendMessage", {
      chat_id: chatId,
      text: reply.text,
      parse_mode: "Markdown",
      disable_web_page_preview: true,
      ...(reply.buttons?.length
        ? { reply_markup: { inline_keyboard: reply.buttons } }
        : {}),
    });

    if (!sendRes.ok) {
      await sendTelegramApi("sendMessage", {
        chat_id: chatId,
        text: reply.text.replace(/[*`]/g, ""),
        disable_web_page_preview: true,
        ...(reply.buttons?.length
          ? { reply_markup: { inline_keyboard: reply.buttons } }
          : {}),
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const human = humanizeError(err, { surface: "bot" });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 500 }
    );
  }
}
