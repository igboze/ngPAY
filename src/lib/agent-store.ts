/**
 * ngPAY Orbit — durable replay + daily-spend store for agent payments.
 *
 * Backend: Cloudflare KV binding `AGENT_STORE` when present (declared in
 * cloudflare.config.ts), otherwise an in-process fallback for local dev
 * with a loud one-time warning. The fallback resets on restart and does
 * not share state across Worker isolates — never rely on it in production.
 *
 * Atomicity — strongest feasible pattern over KV (docs/threat-model.md):
 * KV has no compare-and-swap and is eventually consistent, and a Durable
 * Object would need a DO class export + migration wired through the
 * vinext/Cloudflare config (entrypoint is `vinext/server/fetch-handler`),
 * which risks breaking deploy. So this store layers:
 *   1. An in-process mutex serializing claim/reserve critical sections
 *      within one isolate (the common concurrent-retry case).
 *   2. Reserve-then-confirm with unique reservation ids in per-reservation
 *      keys (`replay-res:{proofId}:{id}`): earliest visible reservation
 *      wins; losers delete their hold. Confirm writes the final
 *      `replay:{proofId}` claim (7-day TTL); release/expiry frees retries.
 *   3. Spend as append-only per-entry keys (no read-modify-write counter
 *      to clobber): pending reservations count toward the daily cap,
 *      confirm makes them durable, release/expiry frees headroom. After
 *      writing its entry a reserver re-reads the day total and rolls
 *      back if the cap is now exceeded. The legacy `spend:{day}` counter
 *      remains a base amount so pre-existing ledgers are not lost.
 * Remaining race (honest, pinned by a test): two requests in different
 * regions whose KV reads never see each other's writes inside the
 * propagation window can both pass. The facilitator settlement is the
 * final arbiter for replay (a proof cannot settle twice on-chain) and
 * per-call/daily caps bound spend blast radius. Strict atomicity =
 * Durable Object; that is the documented mainnet upgrade path.
 */

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
  list?(opts: {
    prefix: string;
  }): Promise<{ keys: { name: string }[]; list_complete?: boolean }>;
}

export interface ProofReservation {
  id: string;
  proofId: string;
}

export interface SpendReservation {
  id: string;
  amountUsd: number;
  /** Day bucket (YYYY-MM-DD, UTC) the reservation counts against. */
  day: string;
}

export interface ReserveOptions {
  now?: Date;
  ttlSeconds?: number;
}

export interface AgentStore {
  kind: "kv" | "memory";
  /** True if this proof id was newly claimed; false if already used. */
  claimProof(proofId: string, ttlSeconds?: number): Promise<boolean>;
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
}

const REPLAY_TTL_SECONDS = 7 * 24 * 3600; // >> 120s payment validity window
const RESERVATION_TTL_SECONDS = 10 * 60;
const SPEND_ENTRY_TTL_SECONDS = 2 * 24 * 3600;
const dayOf = (now: Date) => now.toISOString().slice(0, 10);
const spendEntryPrefix = (day: string) => `spend-entry:${day}:`;
const spendEntryKey = (day: string, id: string) => `${spendEntryPrefix(day)}${id}`;
const proofResPrefix = (proofId: string) => `replay-res:${proofId}:`;
const proofResKey = (proofId: string, id: string) => `${proofResPrefix(proofId)}${id}`;

function newReservationId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

function assertValidAmount(amountUsd: number, capUsd: number): void {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new RangeError(`amountUsd must be positive and finite, got ${amountUsd}`);
  }
  if (!Number.isFinite(capUsd) || capUsd <= 0) {
    throw new RangeError(`capUsd must be positive and finite, got ${capUsd}`);
  }
}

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

    async claimProof(proofId, ttlSeconds = REPLAY_TTL_SECONDS) {
      // Reserve + confirm in one step (back-compat for existing callers).
      // The final claim keeps the caller's TTL (default 7 days).
      const res = await store.reserveProof(proofId, {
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
  };
  return store;
}

export function createMemoryAgentStore(): AgentStore {
  // Single isolate: check-and-set with no await in between is atomic.
  // Expiry is logical (expiresAt vs the caller's now) to mirror KV store.
  const proofs = new Map<
    string,
    { state: "reserved" | "confirmed"; id: string; expiresAt: number }
  >();
  const spendEntries = new Map<string, SpendEntry & { day: string }>();

  const liveProof = (proofId: string, nowMs: number) => {
    const p = proofs.get(proofId);
    if (p && p.state === "reserved" && p.expiresAt <= nowMs) {
      proofs.delete(proofId);
      return undefined;
    }
    return p;
  };
  const spentForDay = (day: string, nowMs: number) => {
    let total = 0;
    for (const e of spendEntries.values()) {
      if (e.day !== day || !(e.amountUsd > 0)) continue;
      if (e.state === "confirmed") total += e.amountUsd;
      else if ((e.expiresAt ?? 0) > nowMs) total += e.amountUsd;
    }
    return total;
  };

  const store: AgentStore = {
    kind: "memory",
    async reserveProof(proofId, opts = {}) {
      const now = opts.now ?? new Date();
      const ttlSeconds = opts.ttlSeconds ?? RESERVATION_TTL_SECONDS;
      if (liveProof(proofId, now.getTime())) return null;
      const id = newReservationId();
      proofs.set(proofId, {
        state: "reserved",
        id,
        expiresAt: now.getTime() + ttlSeconds * 1000,
      });
      return { id, proofId };
    },
    async confirmProof(res) {
      const p = proofs.get(res.proofId);
      if (p && p.id !== res.id) return false;
      proofs.set(res.proofId, {
        state: "confirmed",
        id: res.id,
        expiresAt: Date.now() + REPLAY_TTL_SECONDS * 1000,
      });
      return true;
    },
    async releaseProof(res) {
      const p = proofs.get(res.proofId);
      if (p && p.state === "reserved" && p.id === res.id) proofs.delete(res.proofId);
    },
    async claimProof(proofId, ttlSeconds = REPLAY_TTL_SECONDS) {
      if (liveProof(proofId, Date.now())) return false;
      proofs.set(proofId, {
        state: "confirmed",
        id: newReservationId(),
        expiresAt: Date.now() + ttlSeconds * 1000,
      });
      return true;
    },
    async spentTodayUsd(now = new Date()) {
      return spentForDay(dayOf(now), now.getTime());
    },
    async recordSpendUsd(amountUsd, now = new Date()) {
      if (!(amountUsd > 0)) return;
      const id = newReservationId();
      spendEntries.set(id, {
        amountUsd,
        state: "confirmed",
        reservationId: id,
        createdAt: now.getTime(),
        day: dayOf(now),
      });
    },
    async reserveSpend(amountUsd, capUsd, opts = {}) {
      assertValidAmount(amountUsd, capUsd);
      const now = opts.now ?? new Date();
      const ttlSeconds = opts.ttlSeconds ?? RESERVATION_TTL_SECONDS;
      const day = dayOf(now);
      if (amountUsd > capUsd) return null;
      if (spentForDay(day, now.getTime()) + amountUsd > capUsd) return null;
      const id = newReservationId();
      spendEntries.set(id, {
        amountUsd,
        state: "pending",
        reservationId: id,
        createdAt: now.getTime(),
        expiresAt: now.getTime() + ttlSeconds * 1000,
        day,
      });
      return { id, amountUsd, day };
    },
    async confirmSpend(res) {
      const e = spendEntries.get(res.id);
      if (e) {
        e.state = "confirmed";
        delete e.expiresAt;
      } else {
        spendEntries.set(res.id, {
          amountUsd: res.amountUsd,
          state: "confirmed",
          reservationId: res.id,
          createdAt: Date.now(),
          day: res.day,
        });
      }
      return true;
    },
    async releaseSpend(res) {
      const e = spendEntries.get(res.id);
      if (e && e.state === "pending") spendEntries.delete(res.id);
    },
  };
  return store;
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
