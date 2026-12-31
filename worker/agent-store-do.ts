/**
 * AgentStoreDO — Durable Object host for the agent-payment replay +
 * daily-spend store (strict atomicity; docs/threat-model.md §5).
 *
 * One global instance (idFromName("ngpay-agent-store-v1"), see
 * createDurableObjectAgentStore) serializes every operation across all
 * Worker isolates and regions. Each RPC method runs the synchronous
 * AgentStoreCore state machine and persists its writes to DO storage
 * before replying. Atomicity: the core check-and-mutate step never
 * awaits, and the only awaits are DO storage operations, during which
 * the runtime's input gates hold other events — so two concurrent
 * reservations can never interleave inside a critical section.
 *
 * Declared in cloudflare.config.ts as
 * `exports: { AgentStoreDO: exports.durableObject({ storage: "sqlite" }) }`
 * and re-exported from worker/index.ts. Renaming this class after first
 * deploy requires a `state: "renamed"` export entry — do not rename
 * casually.
 */
import { DurableObject } from "cloudflare:workers";
import {
  AgentStoreCore,
  dayOf,
  type ProofReservation,
  type RateLimitDecision,
  type SpendReservation,
  type StoreWrite,
} from "../src/lib/agent-store-core";

export class AgentStoreDO extends DurableObject {
  private core: AgentStoreCore | null = null;

  private async ready(): Promise<AgentStoreCore> {
    if (this.core) return this.core;
    await this.ctx.blockConcurrencyWhile(async () => {
      if (this.core) return;
      const entries = await this.ctx.storage.list<string>();
      const core = AgentStoreCore.fromEntries(entries);
      // Bound storage growth: drop expired holds/claims/stale spend.
      await this.apply(core.prune(Date.now()).writes);
      this.core = core;
    });
    // blockConcurrencyWhile ran the callback to completion.
    if (!this.core) throw new Error("AgentStoreDO failed to initialize");
    return this.core;
  }

  private async apply(writes: StoreWrite[]): Promise<void> {
    for (const w of writes) {
      if (w.value === null) await this.ctx.storage.delete(w.key);
      else await this.ctx.storage.put(w.key, w.value);
    }
  }

  /**
   * Run one core operation and persist it. If persistence fails, drop
   * the in-memory core so the next call reloads from storage instead of
   * trusting state that may not be durable, then surface the error —
   * callers reserve before settlement, so a failed reserve simply
   * refuses the payment rather than settling unrecorded.
   */
  private async run<T>(op: (core: AgentStoreCore) => { writes: StoreWrite[] } & T): Promise<T> {
    const core = await this.ready();
    const result = op(core);
    try {
      await this.apply(result.writes);
    } catch (err) {
      this.core = null;
      throw err;
    }
    return result;
  }

  async reserveProof(
    proofId: string,
    ttlSeconds?: number,
    nowMs?: number
  ): Promise<ProofReservation | null> {
    const { reservation } = await this.run((core) =>
      core.reserveProof(proofId, nowMs ?? Date.now(), ttlSeconds)
    );
    return reservation;
  }

  async confirmProof(res: ProofReservation, nowMs?: number): Promise<boolean> {
    const { ok } = await this.run((core) => core.confirmProof(res, nowMs ?? Date.now()));
    return ok;
  }

  async releaseProof(res: ProofReservation): Promise<void> {
    await this.run((core) => core.releaseProof(res));
  }

  async claimProof(
    proofId: string,
    ttlSeconds?: number,
    nowMs?: number
  ): Promise<boolean> {
    const { ok } = await this.run((core) =>
      core.claimProof(proofId, nowMs ?? Date.now(), ttlSeconds)
    );
    return ok;
  }

  async spentTodayUsd(nowMs?: number): Promise<number> {
    const core = await this.ready();
    const now = nowMs ?? Date.now();
    return core.spentTodayUsd(dayOf(new Date(now)), now);
  }

  async recordSpendUsd(amountUsd: number, nowMs?: number): Promise<void> {
    await this.run((core) => core.recordSpendUsd(amountUsd, nowMs ?? Date.now()));
  }

  async reserveSpend(
    amountUsd: number,
    capUsd: number,
    ttlSeconds?: number,
    nowMs?: number
  ): Promise<SpendReservation | null> {
    const { reservation } = await this.run((core) =>
      core.reserveSpend(amountUsd, capUsd, nowMs ?? Date.now(), ttlSeconds)
    );
    return reservation;
  }

  async confirmSpend(res: SpendReservation, nowMs?: number): Promise<boolean> {
    const { ok } = await this.run((core) => core.confirmSpend(res, nowMs ?? Date.now()));
    return ok;
  }

  async releaseSpend(res: SpendReservation): Promise<void> {
    await this.run((core) => core.releaseSpend(res));
  }

  /**
   * Global rate limit (bug M1): this one DO instance serializes every
   * check across all isolates/regions, so the fixed-window counter is
   * exact — unlike the old per-isolate limiters. No class rename or
   * storage migration: rate-limit buckets are new `ratelimit:` keys in
   * the existing DO storage, pruned on init like other records.
   */
  async checkRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number,
    nowMs?: number
  ): Promise<RateLimitDecision> {
    const { decision } = await this.run((core) =>
      core.checkRateLimit(bucketKey, limit, windowSeconds, nowMs ?? Date.now())
    );
    return decision;
  }
}
