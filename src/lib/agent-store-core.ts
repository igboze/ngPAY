/**
 * ngPAY Orbit — synchronous state machine for agent-payment replay +
 * daily-spend reservations (see docs/threat-model.md §5).
 *
 * This core is deliberately synchronous and dependency-free: every method
 * checks and mutates in one uninterrupted step, so whoever serializes
 * calls to it gets strict atomicity. Two hosts do that:
 *   - the Durable Object (`worker/agent-store-do.ts`): one global DO
 *     instance serializes every request across all Worker isolates and
 *     regions, persisting the returned writes to DO storage;
 *   - the in-process memory store (`createMemoryAgentStore`): one
 *     isolate, local-dev fallback only.
 * The KV store cannot use this core (KV reads/writes are async and
 * eventually consistent); it keeps its own reserve-then-confirm pattern.
 *
 * Each mutating method returns the storage writes that make the mutation
 * durable (`value: null` = delete). The DO applies them before replying,
 * so a confirmed reservation survives eviction/restart. Keys are
 * `proof:<proofId>` and `spend:<yyyy-mm-dd>:<reservationId>`, values JSON.
 */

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

export const REPLAY_TTL_SECONDS = 7 * 24 * 3600; // >> 120s payment validity window
export const RESERVATION_TTL_SECONDS = 10 * 60;
export const SPEND_ENTRY_TTL_SECONDS = 2 * 24 * 3600;

export const dayOf = (now: Date) => now.toISOString().slice(0, 10);

export function newReservationId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

export function assertValidAmount(amountUsd: number, capUsd: number): void {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new RangeError(`amountUsd must be positive and finite, got ${amountUsd}`);
  }
  if (!Number.isFinite(capUsd) || capUsd <= 0) {
    throw new RangeError(`capUsd must be positive and finite, got ${capUsd}`);
  }
}

export interface ProofRecord {
  state: "reserved" | "confirmed";
  id: string;
  expiresAt: number;
}

export interface RateLimitRecord {
  windowStart: number;
  count: number;
  expiresAt: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
  limit: number;
  windowSeconds: number;
}

export interface SpendRecord {
  amountUsd: number;
  state: "pending" | "confirmed";
  reservationId: string;
  createdAt: number;
  /** Pending entries stop counting after this; confirmed entries omit it. */
  expiresAt?: number;
  day: string;
}

/** One durable write the host must apply; `value: null` deletes the key. */
export interface StoreWrite {
  key: string;
  value: string | null;
}

const proofKey = (proofId: string) => `proof:${proofId}`;
const rateLimitKey = (bucketKey: string) => `ratelimit:${bucketKey}`;
const spendKey = (day: string, id: string) => `spend:${day}:${id}`;
// USD amounts are floats; tolerate representation error at the cap edge
// without letting a real overage through.
const CAP_EPSILON = 1e-9;

export class AgentStoreCore {
  private proofs = new Map<string, ProofRecord>();
  private spend = new Map<string, SpendRecord>();
  private rateLimits = new Map<string, RateLimitRecord>();

  /** Rebuild state from persisted entries (DO storage list). */
  static fromEntries(entries: Iterable<readonly [string, string]>): AgentStoreCore {
    const core = new AgentStoreCore();
    for (const [key, raw] of entries) {
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        continue; // corrupt/foreign entry: ignore, never crash the store
      }
      if (key.startsWith("proof:") && value && typeof value === "object") {
        const rec = value as ProofRecord;
        if (rec.id && (rec.state === "reserved" || rec.state === "confirmed")) {
          core.proofs.set(key.slice("proof:".length), rec);
        }
      } else if (key.startsWith("ratelimit:") && value && typeof value === "object") {
        const rec = value as RateLimitRecord;
        if (Number.isFinite(rec.windowStart) && rec.count > 0 && rec.expiresAt > 0) {
          core.rateLimits.set(key.slice("ratelimit:".length), rec);
        }
      } else if (key.startsWith("spend:") && value && typeof value === "object") {
        const rec = value as SpendRecord;
        if (rec.reservationId && rec.day && rec.amountUsd > 0) {
          core.spend.set(rec.reservationId, rec);
        }
      }
    }
    return core;
  }

  private liveProof(proofId: string, nowMs: number): ProofRecord | undefined {
    const p = this.proofs.get(proofId);
    if (p && p.expiresAt <= nowMs) {
      // Reserved holds expire so a failed settlement can retry; confirmed
      // claims expire after REPLAY_TTL_SECONDS (>> payment validity).
      this.proofs.delete(proofId);
      return undefined;
    }
    return p;
  }

  reserveProof(
    proofId: string,
    nowMs: number,
    ttlSeconds: number = RESERVATION_TTL_SECONDS
  ): { reservation: ProofReservation | null; writes: StoreWrite[] } {
    const live = this.liveProof(proofId, nowMs);
    if (live) return { reservation: null, writes: [] };
    const id = newReservationId();
    const rec: ProofRecord = {
      state: "reserved",
      id,
      expiresAt: nowMs + ttlSeconds * 1000,
    };
    this.proofs.set(proofId, rec);
    return {
      reservation: { id, proofId },
      writes: [{ key: proofKey(proofId), value: JSON.stringify(rec) }],
    };
  }

  /** Finalize a proof reservation. Idempotent for the holder. */
  confirmProof(
    res: ProofReservation,
    nowMs: number
  ): { ok: boolean; writes: StoreWrite[] } {
    const p = this.liveProof(res.proofId, nowMs);
    if (p && p.id !== res.id) return { ok: false, writes: [] };
    // Even if our hold expired/was released, settlement succeeded: the
    // proof must burn so it cannot unlock a second delivery.
    const rec: ProofRecord = {
      state: "confirmed",
      id: res.id,
      expiresAt: nowMs + REPLAY_TTL_SECONDS * 1000,
    };
    this.proofs.set(res.proofId, rec);
    return { ok: true, writes: [{ key: proofKey(res.proofId), value: JSON.stringify(rec) }] };
  }

  releaseProof(res: ProofReservation): { writes: StoreWrite[] } {
    const p = this.proofs.get(res.proofId);
    if (p && p.state === "reserved" && p.id === res.id) {
      this.proofs.delete(res.proofId);
      return { writes: [{ key: proofKey(res.proofId), value: null }] };
    }
    return { writes: [] };
  }

  /** Reserve + confirm in one atomic step (back-compat claim API). */
  claimProof(
    proofId: string,
    nowMs: number,
    ttlSeconds: number = REPLAY_TTL_SECONDS
  ): { ok: boolean; writes: StoreWrite[] } {
    if (this.liveProof(proofId, nowMs)) return { ok: false, writes: [] };
    const rec: ProofRecord = {
      state: "confirmed",
      id: newReservationId(),
      expiresAt: nowMs + ttlSeconds * 1000,
    };
    this.proofs.set(proofId, rec);
    return { ok: true, writes: [{ key: proofKey(proofId), value: JSON.stringify(rec) }] };
  }

  spentTodayUsd(day: string, nowMs: number): number {
    let total = 0;
    for (const e of this.spend.values()) {
      if (e.day !== day || !(e.amountUsd > 0)) continue;
      if (e.state === "confirmed") total += e.amountUsd;
      else if ((e.expiresAt ?? 0) > nowMs) total += e.amountUsd;
    }
    return total;
  }

  recordSpendUsd(amountUsd: number, nowMs: number): { writes: StoreWrite[] } {
    if (!(amountUsd > 0)) return { writes: [] };
    const day = dayOf(new Date(nowMs));
    const id = newReservationId();
    const rec: SpendRecord = {
      amountUsd,
      state: "confirmed",
      reservationId: id,
      createdAt: nowMs,
      day,
    };
    this.spend.set(id, rec);
    return { writes: [{ key: spendKey(day, id), value: JSON.stringify(rec) }] };
  }

  reserveSpend(
    amountUsd: number,
    capUsd: number,
    nowMs: number,
    ttlSeconds: number = RESERVATION_TTL_SECONDS
  ): { reservation: SpendReservation | null; writes: StoreWrite[] } {
    assertValidAmount(amountUsd, capUsd);
    const day = dayOf(new Date(nowMs));
    if (this.spentTodayUsd(day, nowMs) + amountUsd > capUsd + CAP_EPSILON) {
      return { reservation: null, writes: [] };
    }
    const id = newReservationId();
    const rec: SpendRecord = {
      amountUsd,
      state: "pending",
      reservationId: id,
      createdAt: nowMs,
      expiresAt: nowMs + ttlSeconds * 1000,
      day,
    };
    this.spend.set(id, rec);
    return {
      reservation: { id, amountUsd, day },
      writes: [{ key: spendKey(day, id), value: JSON.stringify(rec) }],
    };
  }

  /** Finalize a spend reservation. Idempotent; never double-counts. */
  confirmSpend(
    res: SpendReservation,
    nowMs: number
  ): { ok: boolean; writes: StoreWrite[] } {
    const existing = this.spend.get(res.id);
    const rec: SpendRecord = existing
      ? { ...existing, state: "confirmed", expiresAt: undefined }
      : {
          amountUsd: res.amountUsd,
          state: "confirmed",
          reservationId: res.id,
          createdAt: nowMs,
          day: res.day,
        };
    this.spend.set(res.id, rec);
    return {
      ok: true,
      writes: [{ key: spendKey(res.day, res.id), value: JSON.stringify(rec) }],
    };
  }

  releaseSpend(res: SpendReservation): { writes: StoreWrite[] } {
    const e = this.spend.get(res.id);
    if (e && e.state === "pending") {
      this.spend.delete(res.id);
      return { writes: [{ key: spendKey(res.day, res.id), value: null }] };
    }
    return { writes: [] };
  }

  /**
   * Atomic fixed-window rate limit. The host serializes calls (the
   * Durable Object globally; the memory store within one isolate), so
   * check-and-increment cannot interleave — this is the global limiter
   * that replaces per-isolate counters (bug M1). Bucket keys must be
   * pre-hashed by the caller (src/lib/rate-limit.ts) so raw IPs / key
   * fingerprints are never persisted.
   */
  checkRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number,
    nowMs: number
  ): { decision: RateLimitDecision; writes: StoreWrite[] } {
    if (!bucketKey || bucketKey.length > 200) {
      throw new RangeError("rate-limit bucketKey must be 1-200 chars");
    }
    if (!Number.isFinite(limit) || limit < 1) {
      throw new RangeError(`rate-limit limit must be >= 1, got ${limit}`);
    }
    if (!Number.isFinite(windowSeconds) || windowSeconds < 1 || windowSeconds > 86_400) {
      throw new RangeError(`rate-limit windowSeconds out of range: ${windowSeconds}`);
    }
    const windowMs = Math.floor(windowSeconds) * 1000;
    const windowStart = Math.floor(nowMs / windowMs) * windowMs;
    // Bound bucket growth between DO evictions: expired buckets are
    // pruned opportunistically once the map gets large.
    const pruneWrites: StoreWrite[] = [];
    if (this.rateLimits.size > 10_000) {
      for (const [k, r] of this.rateLimits) {
        if (r.expiresAt <= nowMs && k !== bucketKey) {
          this.rateLimits.delete(k);
          pruneWrites.push({ key: rateLimitKey(k), value: null });
        }
      }
    }
    const existing = this.rateLimits.get(bucketKey);
    const rec: RateLimitRecord =
      existing && existing.windowStart === windowStart
        ? { ...existing, count: existing.count + 1 }
        : { windowStart, count: 1, expiresAt: windowStart + windowMs };
    this.rateLimits.set(bucketKey, rec);
    const allowed = rec.count <= Math.floor(limit);
    return {
      decision: {
        allowed,
        retryAfterSeconds: allowed
          ? 0
          : Math.max(1, Math.ceil((windowStart + windowMs - nowMs) / 1000)),
        remaining: Math.max(0, Math.floor(limit) - rec.count),
        limit: Math.floor(limit),
        windowSeconds: Math.floor(windowSeconds),
      },
      writes: [
        ...pruneWrites,
        { key: rateLimitKey(bucketKey), value: JSON.stringify(rec) },
      ],
    };
  }

  /** Drop expired holds/claims and stale spend so storage stays bounded. */
  prune(nowMs: number): { writes: StoreWrite[] } {
    const writes: StoreWrite[] = [];
    for (const [proofId, p] of this.proofs) {
      if (p.expiresAt <= nowMs) {
        this.proofs.delete(proofId);
        writes.push({ key: proofKey(proofId), value: null });
      }
    }
    for (const [bucketKey, r] of this.rateLimits) {
      if (r.expiresAt <= nowMs) {
        this.rateLimits.delete(bucketKey);
        writes.push({ key: rateLimitKey(bucketKey), value: null });
      }
    }
    const cutoffDay = dayOf(new Date(nowMs - SPEND_ENTRY_TTL_SECONDS * 1000));
    for (const [id, e] of this.spend) {
      const expiredPending = e.state === "pending" && (e.expiresAt ?? 0) <= nowMs;
      if (expiredPending || e.day < cutoffDay) {
        this.spend.delete(id);
        writes.push({ key: spendKey(e.day, id), value: null });
      }
    }
    return { writes };
  }
}
