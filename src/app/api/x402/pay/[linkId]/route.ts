import { NextRequest } from "next/server";
import { handleX402Resource } from "@/lib/x402-handler";

export const dynamic = "force-dynamic";

/**
 * Pay an Orbit Link via x402 (Stellar Testnet prototype).
 * Revenue is addressed to the link's W... muxed address and allocated
 * wallet/savings/spend per the link's split. See docs/x402-mcp.md.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ linkId: string }> }
) {
  const { linkId } = await params;
  return handleX402Resource(req, {
    linkId,
    resourceName: `ngpay-orbit-link-${linkId}-receipt`,
  });
}
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ linkId: string }> }
) {
  return GET(req, ctx);
}
