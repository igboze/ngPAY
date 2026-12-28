import { NextResponse } from "next/server";
import { checkDbHealth, prisma } from "@/lib/db";
import { isPrivyConfigured } from "@/lib/auth";
import {
  isVibedConfigured,
  isVibedLiveMode,
  isVibedSandboxMode,
} from "@/lib/vibed";
import { isTerminalConfigured } from "@/lib/terminal";
import { isTelegramConfigured } from "@/lib/telegram";
import { getNgpayMint } from "@/lib/solana";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await checkDbHealth();

  let metrics = {
    usersCount: 0,
    cardsCount: 0,
    bridgeCount: 0,
    tradesCount: 0,
    pajOrdersCount: 0,
    linksCount: 0,
  };

  if (db.ok) {
    try {
      const [usersCount, cardsCount, bridgeCount, tradesCount, pajOrdersCount, linksCount] =
        await Promise.all([
          prisma.user.count(),
          prisma.cardRecord.count(),
          prisma.bridgeIntent.count(),
          prisma.tradeReceipt.count(),
          prisma.pajRampOrder.count(),
          prisma.paymentLink.count(),
        ]);
      metrics = {
        usersCount,
        cardsCount,
        bridgeCount,
        tradesCount,
        pajOrdersCount,
        linksCount,
      };
    } catch {
      // Tables may not be pushed yet
    }
  }

  return NextResponse.json(
    {
      status: db.ok ? "ok" : "degraded",
      service: "ngPAY",
      timestamp: new Date().toISOString(),
      database: db,
      integrations: {
        privyConfigured: isPrivyConfigured(),
        vibedConfigured: isVibedConfigured(),
        vibedLiveMode: isVibedLiveMode(),
        vibedSandboxMode: isVibedSandboxMode(),
        terminalConfigured: isTerminalConfigured(),
        pajConfigured: Boolean((process.env.PAJ_API_KEY || "").trim()),
        pajEnv: (process.env.PAJ_ENV || "production").trim(),
        nearIntentsJwtConfigured: Boolean((process.env.NEAR_INTENTS_JWT || "").trim()),
        telegramConfigured: isTelegramConfigured(),
        ngpayMintConfigured: Boolean(getNgpayMint()),
      },
      metrics,
    },
    { status: db.ok ? 200 : 200 }
  );
}
