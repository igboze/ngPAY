import { NextRequest, NextResponse } from "next/server";
import { handleMcpJsonRpc, MCP_TOOLS } from "@/lib/mcp-tools";
import {
  authorizeMcpRequest,
  loadMcpAuthConfig,
  loadRateLimitConfig,
} from "@/lib/agent-security";
import {
  enforceRateLimit,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * MCP over HTTP (JSON-RPC 2.0), Stellar Testnet prototype.
 * Auth: Authorization: Bearer <MCP_API_KEY>. Write tools fail closed when
 * MCP_API_KEY is unset; reads require auth unless MCP_PUBLIC_READS=true.
 * Globally rate limited per IP/key (DO/KV, fail-closed). For local stdio use: npm run mcp (local-trust).
 */
export async function GET(req: NextRequest) {
  const decision = authorizeMcpRequest(
    loadMcpAuthConfig(),
    req.headers.get("authorization")
  );
  if (!decision.allowed) {
    return NextResponse.json(
      { error: decision.error, code: decision.code },
      { status: decision.status }
    );
  }
  return NextResponse.json({
    name: "ngpay-orbit",
    version: "0.1.0-testnet",
    network: "stellar:testnet",
    transport: "json-rpc-http (POST, Bearer auth) or stdio (npm run mcp, local-trust)",
    tools: MCP_TOOLS.map((t) => t.name),
    notice: "Testnet prototype. No real funds move. Value-moving tools are capped and authenticated; see docs/x402-mcp.md.",
  });
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  // Global limiter (bug M1), fail-closed: MCP includes value-moving
  // write tools, so it never runs unthrottled.
  const rl = await enforceRateLimit({
    scope: "mcp",
    key: requestClientKey(req),
    limit: loadRateLimitConfig().mcpPerMinute,
    fail: "closed",
    hostname: requestHostname(req),
  });
  const refusal = rateLimitRefusal(rl, {
    jsonrpc: "2.0",
    id: null,
    error: {
      code: -32029,
      message:
        rl.status === 503
          ? "Rate limiter unavailable; MCP is refusing requests."
          : "Rate limit exceeded. Slow down and retry.",
      data: { code: rl.status === 503 ? "rate_limiter_unavailable" : "rate_limited" },
    },
  });
  if (refusal) return refusal;

  let msg: unknown;
  try {
    msg = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: body must be JSON-RPC." } },
      { status: 400 }
    );
  }

  const cfg = loadMcpAuthConfig();
  const messages = (Array.isArray(msg) ? msg : [msg]) as Array<Record<string, unknown>>;
  // Authorize every message before executing any (batch-safe, fail closed).
  for (const m of messages) {
    const toolName =
      m.method === "tools/call"
        ? String((m.params as Record<string, unknown> | undefined)?.name || "")
        : undefined;
    const decision = authorizeMcpRequest(cfg, authHeader, toolName);
    if (!decision.allowed) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: (m.id as string | number | null) ?? null,
          error: { code: -32001, message: decision.error, data: { code: decision.code } },
        },
        { status: decision.status }
      );
    }
  }

  const replies = [];
  for (const m of messages) {
    const r = await handleMcpJsonRpc(m);
    if (r) replies.push(r);
  }
  if (!replies.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(msg) ? replies : replies[0]);
}
