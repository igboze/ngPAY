import { NextRequest, NextResponse } from "next/server";
import { humanizeError } from "@/lib/human-error";
import { sendTelegramApi, TELEGRAM_COMMANDS } from "@/lib/telegram-bot";

export const dynamic = "force-dynamic";

export async function GET() {
  const configured = Boolean(process.env.TELEGRAM_BOT_TOKEN);
  let botInfo: unknown = null;
  if (configured) {
    const me = await sendTelegramApi("getMe", {});
    if (me.ok) botInfo = me.result;
  }
  return NextResponse.json({
    configured,
    botInfo,
    commands: TELEGRAM_COMMANDS,
  });
}

/**
 * Registers the live Telegram webhook, all 12 slash commands, and the native
 * Telegram Mini App Menu Button in one call once TELEGRAM_BOT_TOKEN & HTTPS URL are configured.
 */
export async function POST(req: NextRequest) {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    return NextResponse.json(
      {
        error:
          "Set TELEGRAM_BOT_TOKEN in your environment variables (e.g. Railway or .env.local) first.",
      },
      { status: 400 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as { appUrl?: string };
  const baseUrl = (
    body.appUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    req.nextUrl.origin
  ).replace(/\/$/, "");

  const webhookUrl = `${baseUrl}/api/telegram/webhook`;

  const [hookRes, cmdsRes, menuRes] = await Promise.all([
    sendTelegramApi("setWebhook", {
      url: webhookUrl,
      ...(process.env.TELEGRAM_WEBHOOK_SECRET
        ? { secret_token: process.env.TELEGRAM_WEBHOOK_SECRET }
        : {}),
    }),
    sendTelegramApi("setMyCommands", { commands: TELEGRAM_COMMANDS }),
    baseUrl.startsWith("https://")
      ? sendTelegramApi("setChatMenuButton", {
          menu_button: {
            type: "web_app",
            text: "Open ngPAY Orbit",
            web_app: { url: baseUrl },
          },
        })
      : Promise.resolve({
          ok: true,
          description: "Skipped web_app menu button on non-HTTPS localhost URL",
        }),
  ]);

  return NextResponse.json({
    ok: hookRes.ok && cmdsRes.ok,
    webhookUrl,
    webhook: hookRes,
    commands: cmdsRes,
    menuButton: menuRes,
  });
}
