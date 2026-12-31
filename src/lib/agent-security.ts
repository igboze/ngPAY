/**
 * ngPAY Orbit — agent surface security (MCP HTTP auth + rate limiting).
 * Pure logic, unit-testable. Testnet prototype; see docs/x402-mcp.md.
 *
 * Auth model for POST /api/mcp:
 * - Authorization: Bearer <MCP_API_KEY> (server-only env, never logged).
 * - Write tools (create_payment_link, pay_link, set_budget) FAIL CLOSED:
 *   if MCP_API_KEY is unset, they refuse — an unconfigured deployment must
 *   never expose value-moving tools unauthenticated.
 * - Read tools + initialize/tools/list require auth by default; operators may
 *   opt into public reads with MCP_PUBLIC_READS=true.
 * - Stdio MCP (npm run mcp) is local-trust (same machine/user) and does not
 *   use this layer.
 */

export const MCP_WRITE_TOOLS = new Set([
  "create_payment_link",
  "pay_link",
  "set_budget",
]);

export interface McpAuthConfig {
  apiKey: string; // server-only, never logged
  publicReads: boolean;
}

export function loadMcpAuthConfig(
  env: Record<string, string | undefined> = process.env
): McpAuthConfig {
  return {
    apiKey: (env.MCP_API_KEY || "").trim(),
    publicReads: (env.MCP_PUBLIC_READS || "").toLowerCase() === "true",
  };
}

/** Constant-time string comparison (lengths leak, contents do not). */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ba.length ^ bb.length;
  const len = Math.max(ba.length, bb.length);
  for (let i = 0; i < len; i++) {
    diff |= (ba[i % Math.max(ba.length, 1)] || 0) ^ (bb[i % Math.max(bb.length, 1)] || 0);
  }
  return diff === 0 && ba.length === bb.length;
}

export function bearerToken(authHeader: string | null | undefined): string {
  const m = /^Bearer\s+(.+)$/i.exec((authHeader || "").trim());
  return m ? m[1].trim() : "";
}

export interface AuthDecision {
  allowed: boolean;
  status: number; // HTTP status when refused
  code: string;
  error: string;
}

const allow: AuthDecision = { allowed: true, status: 200, code: "ok", error: "" };

/**
 * Decide whether an MCP HTTP request may proceed.
 * toolName is set for tools/call; undefined for initialize/tools/list/ping.
 */
export function authorizeMcpRequest(
  cfg: McpAuthConfig,
  authHeader: string | null | undefined,
  toolName?: string
): AuthDecision {
  const isWrite = !!toolName && MCP_WRITE_TOOLS.has(toolName);
  const token = bearerToken(authHeader);
  const authed = !!cfg.apiKey && !!token && constantTimeEqual(token, cfg.apiKey);

  if (isWrite) {
    if (!cfg.apiKey) {
      return {
        allowed: false,
        status: 503,
        code: "mcp_auth_not_configured",
        error:
          "Value-moving MCP tools are disabled: MCP_API_KEY is not set on the server. Set it (wrangler secret put MCP_API_KEY) and send Authorization: Bearer <key>. See docs/x402-mcp.md.",
      };
    }
    if (!authed) {
      return {
        allowed: false,
        status: 401,
        code: "mcp_unauthorized",
        error: "This tool requires Authorization: Bearer <MCP_API_KEY>.",
      };
    }
    return allow;
  }

  // Reads / discovery.
  if (cfg.publicReads) return allow;
  if (!cfg.apiKey) {
    return {
      allowed: false,
      status: 503,
      code: "mcp_auth_not_configured",
      error:
        "MCP HTTP is not configured: set MCP_API_KEY, or set MCP_PUBLIC_READS=true to allow unauthenticated read-only tools. See docs/x402-mcp.md.",
    };
  }
  if (!authed) {
    return {
      allowed: false,
      status: 401,
      code: "mcp_unauthorized",
      error: "Send Authorization: Bearer <MCP_API_KEY>, or ask the operator to enable MCP_PUBLIC_READS.",
    };
  }
  return allow;
}

/* ------------------------- admin endpoint auth -------------------------- */
/**
 * Auth model for /api/admin/* (sweep recovery, src/lib/sweep-recovery.ts):
 * - Authorization: Bearer <NGPAY_ADMIN_API_KEY> (dedicated server-only env,
 *   never the MCP key, never logged).
 * - FAILS CLOSED: if NGPAY_ADMIN_API_KEY is unset the endpoint refuses
 *   every request with 503 — there is no public-reads opt-in here, ever.
 *   The admin key can trigger settler sweeps (bounded on-chain to a link's
 *   configured destinations), so it is operator-only surface.
 */
export interface AdminAuthConfig {
  apiKey: string; // server-only, never logged
}

export function loadAdminAuthConfig(
  env: Record<string, string | undefined> = process.env
): AdminAuthConfig {
  return { apiKey: (env.NGPAY_ADMIN_API_KEY || "").trim() };
}

export function authorizeAdminRequest(
  cfg: AdminAuthConfig,
  authHeader: string | null | undefined
): AuthDecision {
  if (!cfg.apiKey) {
    return {
      allowed: false,
      status: 503,
      code: "admin_auth_not_configured",
      error:
        "Admin endpoint is disabled: NGPAY_ADMIN_API_KEY is not set on the server. Set it (wrangler secret put NGPAY_ADMIN_API_KEY) and send Authorization: Bearer <key>. See docs/x402-mcp.md.",
    };
  }
  const token = bearerToken(authHeader);
  if (!token || !constantTimeEqual(token, cfg.apiKey)) {
    return {
      allowed: false,
      status: 401,
      code: "admin_unauthorized",
      error: "This endpoint requires Authorization: Bearer <NGPAY_ADMIN_API_KEY>.",
    };
  }
  return allow;
}

/* --------------------------- rate limiting ------------------------------ */
/**
 * Fixed-window limiter, in-process per Worker isolate. This is ONLY the
 * degraded fallback for public reads when the global limiter errors
 * (src/lib/rate-limit.ts, bug M1) — production limits run through the
 * AgentStoreDO/KV global limiter, never this counter alone.
 */
export interface RateLimitConfig {
  mcpPerMinute: number;
  x402PerMinute: number;
  adminPerMinute: number;
}

export function loadRateLimitConfig(
  env: Record<string, string | undefined> = process.env
): RateLimitConfig {
  const n = (v: string | undefined, d: number) => {
    const x = Number(v);
    return Number.isFinite(x) && x > 0 ? Math.floor(x) : d;
  };
  return {
    mcpPerMinute: n(env.MCP_RATE_LIMIT_PER_MINUTE, 60),
    x402PerMinute: n(env.X402_RATE_LIMIT_PER_MINUTE, 30),
    adminPerMinute: n(env.ADMIN_RATE_LIMIT_PER_MINUTE, 30),
  };
}

export class FixedWindowRateLimiter {
  private buckets = new Map<string, { windowStart: number; count: number }>();
  constructor(private limitPerMinute: number) {}

  check(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const windowMs = 60_000;
    const windowStart = Math.floor(now / windowMs) * windowMs;
    const b = this.buckets.get(key);
    if (!b || b.windowStart !== windowStart) {
      this.buckets.set(key, { windowStart, count: 1 });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    b.count += 1;
    if (b.count > this.limitPerMinute) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  _resetForTests(): void {
    this.buckets.clear();
  }
}

const limiters = new Map<string, FixedWindowRateLimiter>();
export function rateLimiterFor(
  scope: "mcp" | "x402" | "admin",
  limitPerMinute: number
): FixedWindowRateLimiter {
  const k = `${scope}:${limitPerMinute}`;
  let l = limiters.get(k);
  if (!l) {
    l = new FixedWindowRateLimiter(limitPerMinute);
    limiters.set(k, l);
  }
  return l;
}

/** Best-effort client identity for rate limiting; never a secret. */
export function clientKey(headers: Headers, authHeader?: string | null): string {
  const ip =
    headers.get("cf-connecting-ip") ||
    (headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown-ip";
  const token = bearerToken(authHeader);
  // Bucket authenticated callers separately without storing the key itself:
  // a short non-cryptographic fingerprint is enough for rate limiting.
  let fp = "";
  if (token) {
    let h = 0x811c9dc5;
    for (let i = 0; i < token.length; i++) {
      h ^= token.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    fp = `:k${h.toString(16)}`;
  }
  return `${ip}${fp}`;
}
