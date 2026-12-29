import { NextRequest } from "next/server";
import { handleX402Resource } from "@/lib/x402-handler";

export const dynamic = "force-dynamic";

/**
 * x402 paywalled demo resource (Stellar Testnet prototype).
 * Unpaid -> 402 + PAYMENT-REQUIRED. Paid -> resource + split receipt.
 * Optional ?linkId=1001 routes revenue to that Orbit Link.
 */
export async function GET(req: NextRequest) {
  return handleX402Resource(req, {
    linkId: req.nextUrl.searchParams.get("linkId") || undefined,
    resourceName: "ngpay-orbit-agent-resource",
  });
}
export async function POST(req: NextRequest) {
  return GET(req);
}
