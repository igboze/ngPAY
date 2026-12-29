import { NextRequest, NextResponse } from "next/server";
import { handleMcpJsonRpc, MCP_TOOLS } from "@/lib/mcp-tools";

export const dynamic = "force-dynamic";

/**
 * MCP over HTTP (JSON-RPC 2.0), Stellar Testnet prototype.
 * POST initialize / tools/list / tools/call. GET returns server info.
 * For local stdio use: npm run mcp
 */
export async function GET() {
  return NextResponse.json({
    name: "ngpay-orbit",
    version: "0.1.0-testnet",
    network: "stellar:testnet",
    transport: "json-rpc-http (POST) or stdio (npm run mcp)",
    tools: MCP_TOOLS.map((t) => t.name),
    notice: "Testnet prototype. No real funds move. Value-moving tools are capped; see docs/x402-mcp.md.",
  });
}

export async function POST(req: NextRequest) {
  let msg: unknown;
  try {
    msg = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: body must be JSON-RPC." } },
      { status: 400 }
    );
  }
  const messages = Array.isArray(msg) ? msg : [msg];
  const replies = [];
  for (const m of messages) {
    const r = await handleMcpJsonRpc(m as Record<string, unknown>);
    if (r) replies.push(r);
  }
  if (!replies.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(msg) ? replies : replies[0]);
}
