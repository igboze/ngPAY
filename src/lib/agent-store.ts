/**
 * ngPAY Orbit — durable replay + daily-spend store for agent payments.
 *
 * Backend preference (docs/threat-model.md §5):
 *   1. Durable Object `AgentStoreDO` (strict atomicity): one global DO
 *      instance serializes every reserve/confirm/release across all
 *      Worker isolates and regions. The class is exported from the
 *      custom Worker entry (`worker/index.ts`, delegating fetch to
 *      vinext) and declared in `cloudflare.config.ts` `exports`; the
 *      entry stashes the namespace (`ctx.exports.AgentStoreDO`) into
 *      `globalThis.__env.AGENT_STORE_DO` for handlers. State machine:
 *      `src/lib/agent-store-core.ts`; DO host: `worker/agent-store-do.ts`.
 *   2. Cloudflare KV binding `AGENT_STORE` (fallback): reserve-then-
 *      confirm with unique reservation ids, earliest-visible-wins,
 *      append-only spend entries, in-isolate mutex. KV is eventually
 *      consistent, so simultaneous cross-region requests can still both
 *      pass inside the propagation window — a documented race, pinned
 *      by a test. Facilitator settlement is the final replay arbiter.
 *   3. In-process memory (local dev only, loud warning): resets on
 *      restart, not shared across isolates. Never rely on it deployed.
 *
 * Handlers reserve before settlement, confirm on success, release on
 * failure (src/lib/agent-payments.ts `reserveAgentPayment`), so a failed
 * settlement neither burns the proof nor eats daily-cap headroom.
 * Unconfirmed reservations expire (default 10 min >> settlement window).
 */

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
  list?(opts: {
    prefix: string;
  }): Promise<{ keys: { name: string }[]; list_complete?: boolean }>;
}

import {
  AgentStoreCore,
  assertValidAmount,
  dayOf,
  newReservationId,
  REPLAY_TTL_SECONDS,
  RESERVATION_TTL_SECONDS,
  SPEND_ENTRY_TTL_SECONDS,
  type ProofReservation,
  type RateLimitDecision,
  type ReserveOptions,
  type SpendReservation,
} from "./agent-store-core";

export type { ProofReservation, RateLimitDecision, ReserveOptions, SpendReservation };

export interface AgentStore {
  kind: "durable-object" | "kv" | "memory";
  /** True if this proof id was newly claimed; false if already used. */
  claimProof(
    proofId: string,
    ttlSeconds?: number,
    opts?: ReserveOptions
  ): Promise<boolean>;
  spentTodayUsd(now?: Date): Promise<number>;
  recordSpendUsd(amountUsd: number, now?: Date): Promise<void>;
  /**
   * Reserve a proof id without finalizing it. Returns null if already
   * claimed/reserved. Confirm after settlement succeeds; release on
   * failure so a legitimate retry is not burned. Unconfirmed reservations
   * expire (default 10 min >> settlement window).
   */
  reserveProof(proofId: string, opts?: ReserveOptions): Promise<ProofReservation | null>;
  /** Finalize a proof reservation. Idempotent for the holder. */
  confirmProof(res: ProofReservation): Promise<boolean>;
  releaseProof(res: ProofReservation): Promise<void>;
  /**
   * Reserve daily-spend headroom: succeeds only if confirmed + pending +
   * amountUsd <= capUsd. Confirm after settlement; release on failure.
   * Pending reservations expire (default 10 min) if neither happens.
   * Throws RangeError on non-positive/non-finite amounts.
   */
  reserveSpend(
    amountUsd: number,
    capUsd: number,
    opts?: ReserveOptions
  ): Promise<SpendReservation | null>;
  /** Finalize a spend reservation. Idempotent; never double-counts. */
  confirmSpend(res: SpendReservation): Promise<boolean>;
  releaseSpend(res: SpendReservation): Promise<void>;
  /**
   * Global fixed-window rate limit (bug M1). Atomic on the Durable
   * Object backend (one instance serializes every isolate/region);
   * KV fallback is append-only entries + list-count (eventually
   * consistent — a burst can overshoot inside the propagation window,
   * labelled via `kind`); memory fallback is per-isolate only and must
   * be treated as degraded by callers (src/lib/rate-limit.ts).
   * `bucketKey` must be pre-hashed — never pass a raw IP or token.
   */
  checkRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number,
    now?: Date
  ): Promise<RateLimitDecision>;
}

const spendEntryPrefix = (day: string) => `spend-entry:${day}:`;
const spendEntryKey = (day: string, id: string) => `${spendEntryPrefix(day)}${id}`;
const proofResPrefix = (proofId: string) => `replay-res:${proofId}:`;
const proofResKey = (proofId: string, id: string) => `${proofResPrefix(proofId)}${id}`;

/** Serialize async critical sections per key within this isolate. */
class KeyedMutex {
  private chains = new Map<string, Promise<unknown>>();
  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.chains.set(
      key,
      next.then(
        () => undefined,
        () => undefined
      )
    );
    return next;
  }
}

interface ProofHold {
  state: "reserved";
  reservationId: string;
  createdAt: number;
  expiresAt: number;
}

interface SpendEntry {
  amountUsd: number;
  state: "pending" | "confirmed";
  reservationId: string;
  createdAt: number;
  /** Pending entries stop counting after this; confirmed entries omit it. */
  expiresAt?: number;
}

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function createKvAgentStore(kv: KvLike): AgentStore {
  const mutex = new KeyedMutex();
  const canList = typeof kv.list === "function";
  // No-list fallback only: ids already folded into the legacy counter, so
  // confirmSpend is idempotent within this isolate.
  const foldedFallbackIds = new Set<string>();

  async function removeKey(key: string): Promise<void> {
    if (typeof kv.delete === "function") {
      await kv.delete(key);
    } else {
      // No delete: tombstone with the minimum KV TTL (60s); readers treat
      // empty/unparseable values as absent and the key self-cleans.
      await kv.put(key, "", { expirationTtl: 60 });
    }
  }

  async function liveProofHolds(proofId: string, nowMs: number): Promise<ProofHold[]> {
    if (!canList) return [];
    const { keys } = await kv.list!({ prefix: proofResPrefix(proofId) });
    const holds: ProofHold[] = [];
    for (const { name } of keys) {
      const hold = parseJson<ProofHold>(await kv.get(name));
      if (hold && hold.state === "reserved" && hold.expiresAt > nowMs) {
        holds.push(hold);
      }
    }
    return holds;
  }

  async function spentForDay(day: string, nowMs: number): Promise<number> {
    // Legacy counter (pre-reservation writes / no-list fallback) is a base;
    // append-only entries add on top without double-counting it.
    let total = Number(await kv.get(`spend:${day}`)) || 0;
    if (canList) {
      const { keys } = await kv.list!({ prefix: spendEntryPrefix(day) });
      for (const { name } of keys) {
        const entry = parseJson<SpendEntry>(await kv.get(name));
        if (!entry || !(entry.amountUsd > 0)) continue;
        if (entry.state === "confirmed") total += entry.amountUsd;
        else if (entry.state === "pending" && (entry.expiresAt ?? 0) > nowMs) {
          total += entry.amountUsd;
        }
      }
    }
    return total;
  }

  async function writeSpendEntry(
    day: string,
    entry: SpendEntry,
    ttlSeconds: number
  ): Promise<void> {
    await kv.put(spendEntryKey(day, entry.reservationId), JSON.stringify(entry), {
      expirationTtl: Math.max(60, ttlSeconds),
    });
  }

  const store: AgentStore = {
    kind: "kv",

    async reserveProof(proofId, opts = {}) {
      const now = opts.now ?? new Date();
      const ttlSeconds = opts.ttlSeconds ?? RESERVATION_TTL_SECONDS;
      return mutex.run(`replay:${proofId}`, async () => {
        // Final claim already exists (incl. legacy ISO-timestamp values).
        if ((await kv.get(`replay:${proofId}`)) !== null) return null;
        if (!canList) {
          // Degraded: single-key hold. Weaker under concurrency, still
          // once-only for sequential retries; documented in threat model.
          const id = newReservationId();
          await kv.put(
            `replay:${proofId}`,
            JSON.stringify({
              state: "reserved",
              reservationId: id,
              createdAt: now.getTime(),
              expiresAt: now.getTime() + ttlSeconds * 1000,
            } satisfies ProofHold),
            { expirationTtl: Math.max(60, ttlSeconds) }
          );
          return { id, proofId };
        }
        // Earliest visible reservation wins.
        if ((await liveProofHolds(proofId, now.getTime())).length > 0) return null;
        const id = newReservationId();
        const hold: ProofHold = {
          state: "reserved",
          reservationId: id,
          createdAt: now.getTime(),
          expiresAt: now.getTime() + ttlSeconds * 1000,
        };
        await kv.put(proofResKey(proofId, id), JSON.stringify(hold), {
          expirationTtl: Math.max(60, ttlSeconds),
        });
        // Re-check: a competing hold that became visible and is earlier
        // (createdAt, then id as tiebreak) beats us — withdraw ours.
        const holds = await liveProofHolds(proofId, now.getTime());
        const beaten = holds.some(
          (h) =>
            h.reservationId !== id &&
            (h.createdAt < hold.createdAt ||
              (h.createdAt === hold.createdAt && h.reservationId < id))
        );
        if (beaten) {
          await removeKey(proofResKey(proofId, id));
          return null;
        }
        return { id, proofId };
      });
    },

    async confirmProof(res) {
      const existing = await kv.get(`replay:${res.proofId}`);
      if (existing !== null) {
        const parsed = parseJson<{ reservationId?: string }>(existing);
        // Ours already (idempotent), or a legacy/other final claim: the
        // proof is claimed either way; only report success if it is ours
        // or was our degraded-mode hold.
        if (parsed?.reservationId === res.id) {
          await kv.put(
            `replay:${res.proofId}`,
            JSON.stringify({ state: "confirmed", reservationId: res.id }),
            { expirationTtl: REPLAY_TTL_SECONDS }
          );
          return true;
        }
        return false;
      }
      await kv.put(
        `replay:${res.proofId}`,
        JSON.stringify({ state: "confirmed", reservationId: res.id }),
        { expirationTtl: REPLAY_TTL_SECONDS }
      );
      await removeKey(proofResKey(res.proofId, res.id));
      return true;
    },

    async releaseProof(res) {
      await removeKey(proofResKey(res.proofId, res.id));
      // Degraded no-list mode stored the hold in the final key itself.
      if (!canList) {
        const existing = parseJson<ProofHold>(await kv.get(`replay:${res.proofId}`));
        if (existing?.state === "reserved" && existing.reservationId === res.id) {
          await removeKey(`replay:${res.proofId}`);
        }
      }
    },

    async claimProof(proofId, ttlSeconds = REPLAY_TTL_SECONDS, opts = {}) {
      // Reserve + confirm in one step (back-compat for existing callers).
      // The final claim keeps the caller's TTL (default 7 days).
      const res = await store.reserveProof(proofId, {
        now: opts.now,
        ttlSeconds: Math.min(ttlSeconds, RESERVATION_TTL_SECONDS),
      });
      if (!res) return false;
      const confirmed = await store.confirmProof(res);
      if (confirmed && ttlSeconds !== REPLAY_TTL_SECONDS) {
        await kv.put(
          `replay:${proofId}`,
          JSON.stringify({ state: "confirmed", reservationId: res.id }),
          { expirationTtl: Math.max(60, ttlSeconds) }
        );
      }
      return confirmed;
    },

    async spentTodayUsd(now = new Date()) {
      return spentForDay(dayOf(now), now.getTime());
    },

    async recordSpendUsd(amountUsd, now = new Date()) {
      if (!(amountUsd > 0)) return;
      const day = dayOf(now);
      if (canList) {
        // Unique entry key: concurrent records cannot clobber each other.
        const id = newReservationId();
        await writeSpendEntry(
          day,
          { amountUsd, state: "confirmed", reservationId: id, createdAt: now.getTime() },
          SPEND_ENTRY_TTL_SECONDS
        );
      } else {
        await mutex.run(`spend:${day}`, async () => {
          const current = Number(await kv.get(`spend:${day}`)) || 0;
          await kv.put(`spend:${day}`, String(current + amountUsd), {
            expirationTtl: SPEND_ENTRY_TTL_SECONDS,
          });
        });
      }
    },

    async reserveSpend(amountUsd, capUsd, opts = {}) {
      assertValidAmount(amountUsd, capUsd);
      const now = opts.now ?? new Date();
      const ttlSeconds = opts.ttlSeconds ?? RESERVATION_TTL_SECONDS;
      const day = dayOf(now);
      if (amountUsd > capUsd) return null;
      return mutex.run(`spend-reserve:${day}`, async () => {
        const before = await spentForDay(day, now.getTime());
        if (before + amountUsd > capUsd) return null;
        const id = newReservationId();
        if (!canList) {
          // Degraded: hold is not recorded until confirm folds it into
          // the legacy counter exactly once (in-isolate id set). Pending
          // holds therefore do not count against the cap in this mode.
          return { id, amountUsd, day };
        }
        await writeSpendEntry(
          day,
          {
            amountUsd,
            state: "pending",
            reservationId: id,
            createdAt: now.getTime(),
            expiresAt: now.getTime() + ttlSeconds * 1000,
          },
          ttlSeconds
        );
        // Re-check including concurrent cross-region holds now visible;
        // roll back if the cap is overshot.
        const after = await spentForDay(day, now.getTime());
        if (after > capUsd) {
          await removeKey(spendEntryKey(day, id));
          return null;
        }
        return { id, amountUsd, day };
      });
    },

    async confirmSpend(res) {
      if (!canList) {
        if (foldedFallbackIds.has(res.id)) return true;
        foldedFallbackIds.add(res.id);
        await mutex.run(`spend:${res.day}`, async () => {
          const current = Number(await kv.get(`spend:${res.day}`)) || 0;
          await kv.put(`spend:${res.day}`, String(current + res.amountUsd), {
            expirationTtl: SPEND_ENTRY_TTL_SECONDS,
          });
        });
        return true;
      }
      // Same entry key rewritten as confirmed: idempotent, no double-count.
      await writeSpendEntry(
        res.day,
        {
          amountUsd: res.amountUsd,
          state: "confirmed",
          reservationId: res.id,
          createdAt: Date.now(),
        },
        SPEND_ENTRY_TTL_SECONDS
      );
      return true;
    },

    async releaseSpend(res) {
      if (!canList) return; // unconfirmed fallback hold was never recorded
      const key = spendEntryKey(res.day, res.id);
      const entry = parseJson<SpendEntry>(await kv.get(key));
      if (entry && entry.state === "pending") await removeKey(key);
    },

    async checkRateLimit(bucketKey, limit, windowSeconds, now = new Date()) {
      if (!bucketKey || bucketKey.length > 200) throw new RangeError("bucketKey 1-200 chars");
      if (!(limit >= 1) || !(windowSeconds >= 1 && windowSeconds <= 86_400)) {
        throw new RangeError("rate-limit limit/window out of range");
      }
      const windowMs = Math.floor(windowSeconds) * 1000;
      const windowStart = Math.floor(now.getTime() / windowMs) * windowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((windowStart + windowMs - now.getTime()) / 1000)
      );
      if (!canList) {
        // Degraded no-list mode: single counter key, in-isolate mutex.
        // Sequentially correct; cross-isolate races remain (documented).
        return mutex.run(`ratelimit:${bucketKey}`, async () => {
          const key = `ratelimit:${bucketKey}:${windowStart}`;
          const count = (Number(await kv.get(key)) || 0) + 1;
          await kv.put(key, String(count), {
            expirationTtl: Math.max(60, retryAfterSeconds),
          });
          return {
            allowed: count <= Math.floor(limit),
            retryAfterSeconds: count <= Math.floor(limit) ? 0 : retryAfterSeconds,
            remaining: Math.max(0, Math.floor(limit) - count),
            limit: Math.floor(limit),
            windowSeconds: Math.floor(windowSeconds),
          };
        });
      }
      // Append-only entry per attempt (unique key, never clobbered),
      // then count this window's entries. Eventually consistent: two
      // regions can both pass inside KV propagation — still far tighter
      // than per-isolate counters, and the DO backend is the strict one.
      const prefix = `ratelimit-entry:${bucketKey}:${windowStart}:`;
      await kv.put(`${prefix}${newReservationId()}`, "1", {
        expirationTtl: Math.max(60, retryAfterSeconds),
      });
      const { keys } = await kv.list!({ prefix });
      const count = keys.length;
      return {
        allowed: count <= Math.floor(limit),
        retryAfterSeconds: count <= Math.floor(limit) ? 0 : retryAfterSeconds,
        remaining: Math.max(0, Math.floor(limit) - count),
        limit: Math.floor(limit),
        windowSeconds: Math.floor(windowSeconds),
      };
    },
  };
  return store;
}

export function createMemoryAgentStore(): AgentStore {
  // Local-dev fallback only. Same state machine as the Durable Object,
  // but confined to this isolate: resets on restart, invisible to other
  // isolates/regions. getAgentStore() warns loudly when this is used.
  const core = new AgentStoreCore();
  const nowMs = (opts?: ReserveOptions) => (opts?.now ?? new Date()).getTime();
  return {
    kind: "memory",
    async reserveProof(proofId, opts = {}) {
      return core.reserveProof(proofId, nowMs(opts), opts.ttlSeconds).reservation;
    },
    async confirmProof(res) {
      return core.confirmProof(res, Date.now()).ok;
    },
    async releaseProof(res) {
      core.releaseProof(res);
    },
    async claimProof(proofId, ttlSeconds = REPLAY_TTL_SECONDS, opts = {}) {
      return core.claimProof(proofId, nowMs(opts), ttlSeconds).ok;
    },
    async spentTodayUsd(now = new Date()) {
      return core.spentTodayUsd(dayOf(now), now.getTime());
    },
    async recordSpendUsd(amountUsd, now = new Date()) {
      core.recordSpendUsd(amountUsd, now.getTime());
    },
    async reserveSpend(amountUsd, capUsd, opts = {}) {
      return core.reserveSpend(amountUsd, capUsd, nowMs(opts), opts.ttlSeconds)
        .reservation;
    },
    async confirmSpend(res) {
      return core.confirmSpend(res, Date.now()).ok;
    },
    async releaseSpend(res) {
      core.releaseSpend(res);
    },
    async checkRateLimit(bucketKey, limit, windowSeconds, now = new Date()) {
      return core.checkRateLimit(bucketKey, limit, windowSeconds, now.getTime()).decision;
    },
  };
}

/**
 * RPC surface of the AgentStoreDO Durable Object (worker/agent-store-do.ts).
 * Plain serializable args; `nowMs` omitted = the DO's own clock is
 * authoritative for expiry, so isolate clock skew cannot extend holds.
 */
export interface AgentStoreDoStub {
  reserveProof(
    proofId: string,
    ttlSeconds?: number,
    nowMs?: number
  ): Promise<ProofReservation | null>;
  confirmProof(res: ProofReservation, nowMs?: number): Promise<boolean>;
  releaseProof(res: ProofReservation): Promise<void>;
  claimProof(proofId: string, ttlSeconds?: number, nowMs?: number): Promise<boolean>;
  spentTodayUsd(nowMs?: number): Promise<number>;
  recordSpendUsd(amountUsd: number, nowMs?: number): Promise<void>;
  reserveSpend(
    amountUsd: number,
    capUsd: number,
    ttlSeconds?: number,
    nowMs?: number
  ): Promise<SpendReservation | null>;
  confirmSpend(res: SpendReservation, nowMs?: number): Promise<boolean>;
  releaseSpend(res: SpendReservation): Promise<void>;
  checkRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number,
    nowMs?: number
  ): Promise<RateLimitDecision>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): AgentStoreDoStub;
}

/**
 * Strictly-atomic store backed by one global Durable Object instance.
 * A single instance is intentional: agent-payment volume is low, and one
 * serializer makes replay + daily-cap arbitration trivially correct
 * across every isolate/region. Shard by day only if volume ever demands
 * it (proofs would still need a global home).
 *
 * The stub is created per operation and the namespace re-resolved per
 * operation: Workers I/O objects (DO stubs, ctx.exports factories) are
 * bound to the request that created them and throw "Cannot perform I/O
 * on behalf of a different request" when cached across requests in an
 * isolate (verified in workerd via Miniflare).
 */
export function createDurableObjectAgentStore(
  nsOrResolver:
    | DurableObjectNamespaceLike
    | (() => DurableObjectNamespaceLike | null)
): AgentStore {
  const getStub = (): AgentStoreDoStub => {
    const ns =
      typeof nsOrResolver === "function" ? nsOrResolver() : nsOrResolver;
    if (!ns) throw new Error("AgentStoreDO namespace is not available");
    return ns.get(ns.idFromName("ngpay-agent-store-v1"));
  };
  const nowMs = (opts?: ReserveOptions) => opts?.now?.getTime();
  return {
    kind: "durable-object",
    reserveProof: (proofId, opts = {}) =>
      getStub().reserveProof(proofId, opts.ttlSeconds, nowMs(opts)),
    confirmProof: (res) => getStub().confirmProof(res),
    releaseProof: (res) => getStub().releaseProof(res),
    claimProof: (proofId, ttlSeconds = REPLAY_TTL_SECONDS, opts = {}) =>
      getStub().claimProof(proofId, ttlSeconds, nowMs(opts)),
    spentTodayUsd: (now) => getStub().spentTodayUsd(now?.getTime()),
    recordSpendUsd: (amountUsd, now) =>
      getStub().recordSpendUsd(amountUsd, now?.getTime()),
    reserveSpend: (amountUsd, capUsd, opts = {}) =>
      getStub().reserveSpend(amountUsd, capUsd, opts.ttlSeconds, nowMs(opts)),
    confirmSpend: (res) => getStub().confirmSpend(res),
    releaseSpend: (res) => getStub().releaseSpend(res),
    checkRateLimit: (bucketKey, limit, windowSeconds, now) =>
      getStub().checkRateLimit(bucketKey, limit, windowSeconds, now?.getTime()),
  };
}

let cached: AgentStore | null = null;
let warned = false;

function bindingCandidates(name: string): unknown[] {
  const g = globalThis as Record<string, unknown>;
  return [
    g[name],
    (g.__env as Record<string, unknown> | undefined)?.[name],
    (g.env as Record<string, unknown> | undefined)?.[name],
  ];
}

/**
 * Resolve the shared `AGENT_STORE` KV binding, if present. Exported so
 * sibling durable stores (sweep recovery) use the same binding instead of
 * re-implementing binding discovery. Null = no binding (local dev).
 */
export function resolveAgentStoreKvBinding(): KvLike | null {
  for (const c of bindingCandidates("AGENT_STORE")) {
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

function resolveDoNamespace(): DurableObjectNamespaceLike | null {
  // Stashed by worker/index.ts from ctx.exports.AgentStoreDO (the
  // cf/config way to reach this Worker's own DO export), or an explicit
  // AGENT_STORE_DO env binding if one is ever declared.
  for (const c of bindingCandidates("AGENT_STORE_DO")) {
    // Note: ctx.exports.<Class> is a function object with namespace
    // methods (verified in workerd via Miniflare), not a plain object.
    if (
      c &&
      (typeof c === "object" || typeof c === "function") &&
      typeof (c as DurableObjectNamespaceLike).idFromName === "function" &&
      typeof (c as DurableObjectNamespaceLike).get === "function"
    ) {
      return c as DurableObjectNamespaceLike;
    }
  }
  return null;
}

const KIND_RANK: Record<AgentStore["kind"], number> = {
  memory: 0,
  kv: 1,
  "durable-object": 2,
};

/**
 * Singleton store: Durable Object > KV > warned in-process fallback.
 * Re-resolves until the best backend is found, so an early call before
 * the Worker entry stashed bindings cannot pin the isolate to the
 * memory fallback for its whole lifetime. Never downgrades.
 */
export function getAgentStore(): AgentStore {
  if (cached && cached.kind === "durable-object") return cached;
  if (resolveDoNamespace()) {
    // Resolver form: namespace + stub are re-acquired per operation
    // (Workers I/O objects cannot cross requests; see above).
    cached = createDurableObjectAgentStore(() => resolveDoNamespace());
    return cached;
  }
  if (cached && KIND_RANK[cached.kind] >= KIND_RANK.kv) return cached;
  const kv = resolveAgentStoreKvBinding();
  if (kv) {
    cached = createKvAgentStore(kv);
    return cached;
  }
  if (cached) return cached;
  if (!warned) {
    warned = true;
    console.warn(
      "[ngpay] No AgentStoreDO namespace or AGENT_STORE KV binding found — replay/spend store is IN-PROCESS ONLY (resets on restart, not shared across isolates). This is local-dev only; deployed Workers must run via worker/index.ts with the DO export declared in cloudflare.config.ts. See docs/x402-mcp.md."
    );
  }
  cached = createMemoryAgentStore();
  return cached;
}

export function _setAgentStoreForTests(store: AgentStore | null): void {
  cached = store;
}
