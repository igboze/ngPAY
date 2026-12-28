import { NextRequest, NextResponse } from "next/server";
import { getTelegramBot } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const expectedSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  if (expectedSecret) {
    const incoming = req.headers.get("x-telegram-bot-api-secret-token");
    if (incoming !== expectedSecret) {
      return NextResponse.json({ error: "Invalid secret token" }, { status: 401 });
    }
  }

  const bot = getTelegramBot();
  if (!bot) {
    return NextResponse.json(
      { error: "TELEGRAM_BOT_TOKEN not configured" },
      { status: 503 }
    );
  }

  try {
    await bot.init();
    const update = await req.json();
    await bot.handleUpdate(update);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Webhook error" },
      { status: 500 }
    );
  }
}
