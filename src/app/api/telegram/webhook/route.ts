import { NextRequest, NextResponse } from "next/server";
import { handleTelegramInput, sendTelegramApi } from "@/lib/telegram-bot";
import { humanizeError } from "@/lib/human-errors";

export const dynamic = "force-dynamic";

interface TelegramUpdate {
  update_id?: number;
  simulate?: boolean;
  input?: string;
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

    // 1. Interactive Bot Simulator mode (used by `/telegram` UI)
    if (body.simulate && typeof body.input === "string") {
      const reply = await handleTelegramInput({
        input: body.input,
        baseUrl: origin,
        userId: body.sessionId || "web-sim-guest",
      });
      return NextResponse.json({ ok: true, simulated: true, reply });
    }

    // 2. Live Telegram Bot API Webhook mode
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (expectedSecret) {
      const provided = req.headers.get("x-telegram-bot-api-secret-token");
      if (provided !== expectedSecret) {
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
