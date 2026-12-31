/**
 * ngPAY Orbit — global rate limiting (bug M1).
 *
 * The old limiters were per-Worker-isolate counters: bursts spread
 * across colos/isolates produced zero 429s. This helper routes every
 * check through the shared agent store instead:
 *   1. AgentStoreDO Durable Object — atomic, one global serializer.
 *   2. AGENT_STORE KV — append-only entries, eventually consistent
 *      (labelled `kv`; a burst can overshoot inside propagation).
 *   3. In-process memory — per-isolate only, labelled `memory` and
 *      treated as degraded (see fail modes below).
 *
 * Fail behaviour is per-endpoint, chosen by the caller:
 *   - "closed": money-moving / admin / demo / signup endpoints. If the
 *     limiter errors, or only the per-isolate memory fallback is
 *     available on a non-localhost host (i.e. the DO/KV binding is
 *     missing in production), refuse with 503 + Retry-After rather
 *     than run unthrottled. Localhost keeps working on memory so local
 *     dev and the judge demo on a laptop are not broken.
 *   - "open": public reads and the real Telegram webhook (dropping
 *     Telegram updates is worse than a soft limit; the webhook secret
 *     is the real gate). Limiter errors degrade to the old
 *     per-isolate limiter, labelled in the result.
 *
 * Bucket keys are SHA-256 hashed before they reach DO/KV storage, so
 * raw IPs and auth-key fingerprints are never persisted.
 */
import { NextResponse } from "next/server";
import { clientKey, FixedWindowRateLimiter } from "./agent-security";
import { getAgentStore, type AgentStore } from "./agent-store";

export type RateLimitFailMode = "closed" | "open";
export type RateLimitBackend = AgentStore["kind"] | "memory-degraded";

export interface RateLimitResult {
  allowed: boolean;
  /** 429 when limited, 503 when fail-closed, 200 when allowed. */
  status: 200 | 429 | 503;
  retryAfterSeconds: number;
  backend: RateLimitBackend;
  /** True when the strict global backend was not used. */
  degraded: boolean;
  code?: "rate_limited" | "rate_limiter_unavailable";
}

export interface RateLimitOptions {
  /** Stable scope name, e.g. "judge-demo", "x402", "admin". */
  scope: string;
  /** Caller identity (usually clientKey(headers)); hashed before storage. */
  key: string;
  limit: number;
  windowSeconds?: number;
  fail: RateLimitFailMode;
  /** Request hostname; memory fallback is only trusted on localhost. */
  hostname?: string | null;
  /** Test seam. */
  store?: AgentStore;
  now?: Date;
}

const localFallbacks = new Map<string, FixedWindowRateLimiter>();
function localCheck(scope: string, key: string, limit: number, windowSeconds: number) {
  // FixedWindowRateLimiter is per-minute; scale the limit for other
  // windows so the degraded path is roughly equivalent.
  const perMinute = Math.max(1, Math.round((limit * 60) / windowSeconds));
  const id = `${scope}:${perMinute}`;
  let limiter = localFallbacks.get(id);
  if (!limiter) {
    limiter = new FixedWindowRateLimiter(perMinute);
    localFallbacks.set(id, limiter);
  }
  return limiter.check(key);
}

async function hashBucket(scope: string, key: string): Promise<string> {
  const data = new TextEncoder().encode(`${scope}\n${key}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${scope}:${hex.slice(0, 40)}`;
}

function isLocalHost(hostname?: string | null): boolean {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".local");
}

export async function enforceRateLimit(opts: RateLimitOptions): Promise<RateLimitResult> {
  const windowSeconds = opts.windowSeconds ?? 60;
  const store = opts.store ?? getAgentStore();

  // Memory fallback on a deployed host means the DO/KV binding is
  // missing: per-isolate counters are exactly bug M1, so money/admin
  // endpoints fail closed instead of pretending to be limited.
  if (
    store.kind === "memory" &&
    opts.fail === "closed" &&
    !isLocalHost(opts.hostname) &&
    process.env.RATE_LIMIT_ALLOW_MEMORY_FALLBACK !== "true"
  ) {
    console.warn(
      `[ngpay] rate limiter for ${opts.scope} has no DO/KV backend on host ${opts.hostname ?? "?"} — failing closed. Bind AgentStoreDO/AGENT_STORE (cloudflare.config.ts) or set RATE_LIMIT_ALLOW_MEMORY_FALLBACK=true for local-only runs.`
    );
    return {
      allowed: false,
      status: 503,
      retryAfterSeconds: 60,
      backend: "memory",
      degraded: true,
      code: "rate_limiter_unavailable",
    };
  }

  try {
    const bucket = await hashBucket(opts.scope, opts.key);
    const decision = await store.checkRateLimit(
      bucket,
      opts.limit,
      windowSeconds,
      opts.now
    );
    return {
      allowed: decision.allowed,
      status: decision.allowed ? 200 : 429,
      retryAfterSeconds: decision.retryAfterSeconds,
      backend: store.kind,
      degraded: store.kind !== "durable-object",
      ...(decision.allowed ? {} : { code: "rate_limited" as const }),
    };
  } catch (err) {
    console.warn(
      `[ngpay] rate limiter (${opts.scope}, backend ${store.kind}) errored:`,
      err instanceof Error ? err.message : err
    );
    if (opts.fail === "closed") {
      return {
        allowed: false,
        status: 503,
        retryAfterSeconds: 60,
        backend: store.kind,
        degraded: true,
        code: "rate_limiter_unavailable",
      };
    }
    const local = localCheck(opts.scope, opts.key, opts.limit, windowSeconds);
    return {
      allowed: local.allowed,
      status: local.allowed ? 200 : 429,
      retryAfterSeconds: local.retryAfterSeconds,
      backend: "memory-degraded",
      degraded: true,
      ...(local.allowed ? {} : { code: "rate_limited" as const }),
    };
  }
}

/** Per-IP (plus auth-key fingerprint when present) identity for a request. */
export function requestClientKey(req: {
  headers: Headers;
}): string {
  return clientKey(req.headers, req.headers.get("authorization"));
}

export function requestHostname(req: {
  headers: Headers;
  nextUrl?: { hostname: string };
  url?: string;
}): string | null {
  if (req.nextUrl?.hostname) return req.nextUrl.hostname;
  const host = req.headers.get("host");
  if (host) return host.split(":")[0];
  try {
    return req.url ? new URL(req.url).hostname : null;
  } catch {
    return null;
  }
}

/**
 * Standard refusal response, or null when allowed. Consumer wording by
 * default; pass `body` for API-shaped errors (MCP JSON-RPC, x402, …).
 */
export function rateLimitRefusal(
  result: RateLimitResult,
  body?: Record<string, unknown>
): NextResponse | null {
  if (result.allowed) return null;
  const fallback =
    result.status === 503
      ? {
          ok: false,
          code: "RATE_LIMITER_UNAVAILABLE",
          error: "This is briefly unavailable while we check request limits.",
          nextStep: "Wait a minute and try again. No funds moved.",
        }
      : {
          ok: false,
          code: "RATE_LIMITED",
          error: "Too many requests from here in the last minute.",
          nextStep: `Wait ${result.retryAfterSeconds}s and try again.`,
        };
  return NextResponse.json(body ?? fallback, {
    status: result.status,
    headers: {
      "Retry-After": String(Math.max(1, result.retryAfterSeconds)),
      "X-RateLimit-Backend": result.backend,
    },
  });
}

/**
 * Demo endpoints are unauthenticated by design (practice money), so at
 * minimum refuse cross-site browser calls: a third-party page must not
 * be able to spend our Friendbot/demo budget from a visitor's browser.
 * Same-origin UI, the Telegram Mini App webview (same origin), and
 * non-browser clients (no Origin/Sec-Fetch-Site, e.g. a judge's curl)
 * still work — the global rate limit + low caps bound those.
 */
export function isCrossSiteBrowserRequest(req: { headers: Headers }): boolean {
  const fetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (fetchSite === "cross-site") return true;
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin && host) {
    try {
      return new URL(origin).host !== host;
    } catch {
      return true;
    }
  }
  return false;
}

export function crossSiteRefusal(): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      code: "CROSS_SITE_DEMO_REFUSED",
      error: "Practice payments only run from the ngPAY Orbit app itself.",
      nextStep: "Open ngPAY Orbit (web or Telegram) and try the practice payment there. No funds moved.",
    },
    { status: 403 }
  );
}

/** Env-tunable limit with a sane default; invalid values fall back. */
export function envLimit(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
