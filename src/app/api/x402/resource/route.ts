import { NextRequest } from "next/server";
import { handleX402Resource } from "@/lib/x402-handler";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export const dynamic = "force-dynamic";

/**
 * x402 paywalled demo resource (Stellar Testnet prototype).
 * Unpaid -> 402 + PAYMENT-REQUIRED. Paid -> resource + split receipt.
 * Optional ?linkId= routes revenue to that Orbit Link. Default is the
 * seeded USDC link (1002): x402 settles USDC, so only a USDC-asset link
 * with USDC-trustlined destinations can return executed_split.
 */
export async function GET(req: NextRequest) {
  return handleX402Resource(req, {
    linkId:
      req.nextUrl.searchParams.get("linkId") ||
      STELLAR_CONFIG.seededLinks.usdcX402LinkId,
    resourceName: "ngpay-orbit-agent-resource",
  });
}
export async function POST(req: NextRequest) {
  return GET(req);
}
