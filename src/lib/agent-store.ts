/**
 * ngPAY Orbit — durable replay + daily-spend store for agent payments.
 *
 * Backend: Cloudflare KV binding `AGENT_STORE` when present (declared in
 * cloudflare.config.ts), otherwise an in-process fallback for local dev
 * with a loud one-time warning. The fallback resets on restart and does
 * not share state across Worker isolates — never rely on it in production.
 *
 * Honest caveat: KV is eventually consistent, so claimProof is
 * atomic-enough, not strictly atomic: two simultaneous requests in
 * different regions could both observe "unclaimed" within the propagation
 * window. The facilitator settlement itself is the final arbiter (a proof
 * cannot settle twice on-chain), and caps bound the blast radius. A
 * Durable Object would give strict atomicity; it needs a DO class export
 * + migration in the vinext/Cloudflare config, so KV is the pragmatic
 * step now and DO is the documented upgrade path (docs/x402-mcp.md).
 */

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export interface AgentStore {
  kind: "kv" | "memory";
  /** True if this proof id was newly claimed; false if already used. */
  claimProof(proofId: string, ttlSeconds?: number): Promise<boolean>;
  spentTodayUsd(now?: Date): Promise<number>;
  recordSpendUsd(amountUsd: number, now?: Date): Promise<void>;
}

const REPLAY_TTL_SECONDS = 7 * 24 * 3600; // >> 120s payment validity window
const dayKey = (now: Date) => `spend:${now.toISOString().slice(0, 10)}`;

export function createKvAgentStore(kv: KvLike): AgentStore {
  return {
    kind: "kv",
    async claimProof(proofId, ttlSeconds = REPLAY_TTL_SECONDS) {
      const key = `replay:${proofId}`;
      if ((await kv.get(key)) !== null) return false;
      await kv.put(key, new Date().toISOString(), { expirationTtl: ttlSeconds });
      return true;
    },
    async spentTodayUsd(now = new Date()) {
      const v = await kv.get(dayKey(now));
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    },
    async recordSpendUsd(amountUsd, now = new Date()) {
      const key = dayKey(now);
      const current = Number(await kv.get(key)) || 0;
      await kv.put(key, String(current + amountUsd), {
        expirationTtl: 2 * 24 * 3600,
      });
    },
  };
}

export function createMemoryAgentStore(): AgentStore {
  const proofs = new Set<string>();
  const spend = new Map<string, number>();
  return {
    kind: "memory",
    async claimProof(proofId) {
      if (proofs.has(proofId)) return false;
      proofs.add(proofId);
      return true;
    },
    async spentTodayUsd(now = new Date()) {
      return spend.get(dayKey(now)) || 0;
    },
    async recordSpendUsd(amountUsd, now = new Date()) {
      const k = dayKey(now);
      spend.set(k, (spend.get(k) || 0) + amountUsd);
    },
  };
}

let cached: AgentStore | null = null;
let warned = false;

function resolveKvBinding(): KvLike | null {
  const g = globalThis as Record<string, unknown>;
  const candidates: unknown[] = [
    g.AGENT_STORE,
    (g.__env as Record<string, unknown> | undefined)?.AGENT_STORE,
    (g.env as Record<string, unknown> | undefined)?.AGENT_STORE,
  ];
  for (const c of candidates) {
    if (
      c &&
      typeof c === "object" &&
      typeof (c as KvLike).get === "function" &&
      typeof (c as KvLike).put === "function"
    ) {
      return c as KvLike;
    }
  }
  return null;
}

/** Singleton store: KV binding if present, else warned in-process fallback. */
export function getAgentStore(): AgentStore {
  if (cached) return cached;
  const kv = resolveKvBinding();
  if (kv) {
    cached = createKvAgentStore(kv);
  } else {
    if (!warned) {
      warned = true;
      console.warn(
        "[ngpay] AGENT_STORE KV binding not found — replay/spend store is IN-PROCESS ONLY (resets on restart, not shared across isolates). Create the KV namespace and bind it as AGENT_STORE before production use. See docs/x402-mcp.md."
      );
    }
    cached = createMemoryAgentStore();
  }
  return cached;
}

export function _setAgentStoreForTests(store: AgentStore | null): void {
  cached = store;
}
