import { NextRequest, NextResponse } from "next/server";
import { discoverSep24Anchor } from "@/lib/sep24";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const domain =
    req.nextUrl.searchParams.get("domain")?.trim() ||
    STELLAR_CONFIG.sep24AnchorDomain;

  const anchor = await discoverSep24Anchor(domain);

  return NextResponse.json({
    anchor,
    africaMainnetAnchors: [
      {
        name: "LinkIO (NGNC)",
        corridor: "NGN ↔ NGNC / USDC (Stellar Native)",
        standard: "SEP-24 · SEP-31 · SDEX Orderbook",
        url: "https://linkio.world",
      },
      {
        name: "Yellow Card",
        corridor: "NGN / GHS / KES / ZAR ↔ Stellar USDC",
        standard: "Licensed Pan-African Anchor & Payments API",
        url: "https://yellowcard.io",
      },
      {
        name: "MoneyGram Access",
        corridor: "Global Cash-In / Cash-Out ↔ Stellar USDC",
        standard: "SEP-24 Hosted Ramp",
        url: "https://moneygram.com",
      },
    ],
  });
}
