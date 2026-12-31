/**
 * Offline unit tests for the agent-store reservation pattern.
 * No secrets, no network. Run: npm run test:store
 *
 * Covers reserve-then-confirm for replay proofs and daily spend over a
 * fake Cloudflare KV (get/put/delete/list), the legacy-key compatibility
 * path, the no-list degraded fallback, the in-process memory store, the
 * Durable Object store (simulated single-instance serialization over
 * the same AgentStoreCore the real DO hosts, with delayed persistence),
 * parallel-claim / parallel-spend concurrency on every backend, and one
 * explicitly-labelled KNOWN LIMITATION: under stale KV reads the
 * eventual-consistency race remains (see docs/threat-model.md).
 */
import assert from "node:assert";
import {
  createDurableObjectAgentStore,
  createKvAgentStore,
  createMemoryAgentStore,
  type AgentStore,
  type AgentStoreDoStub,
  type DurableObjectNamespaceLike,
  type KvLike,
} from "../src/lib/agent-store";
import { AgentStoreCore } from "../src/lib/agent-store-core";

let passed = 0;
async function ok(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

function fakeKv(): KvLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(k) {
      return data.get(k) ?? null;
    },
    async put(k, v) {
      data.set(k, v);
    },
    async delete(k) {
      data.delete(k);
    },
    async list({ prefix }) {
      return {
        keys: [...data.keys()]
          .filter((k) => k.startsWith(prefix))
          .sort()
          .map((name) => ({ name })),
        list_complete: true,
      };
    },
  };
}

const DAY = new Date("2026-12-30T10:00:00Z");

await ok("kv replay: claim once-only, distinct proofs independent", async () => {
  const store = createKvAgentStore(fakeKv());
  assert.equal(await store.claimProof("proof-a"), true);
  assert.equal(await store.claimProof("proof-a"), false);
  assert.equal(await store.claimProof("proof-b"), true);
});

await ok("kv replay: reservation blocks, release frees, confirm is final", async () => {
  const store = createKvAgentStore(fakeKv());
  // Long TTL: claimProof below uses the real clock, so a default-TTL hold
  // anchored at the fixed DAY would already be expired when this test
  // runs more than 10 minutes after DAY (time-bomb fixed 2026-12-30).
  const first = await store.reserveProof("proof-r", {
    now: DAY,
    ttlSeconds: 30 * 24 * 3600,
  });
  assert.ok(first);
  assert.equal(await store.reserveProof("proof-r", { now: DAY }), null);
  // Explicit now: the hold is anchored at DAY, so a wall-clock claim
  // after DAY+10min would (correctly) see it expired — this assertion
  // must not depend on when the suite runs.
  assert.equal(await store.claimProof("proof-r", undefined, { now: DAY }), false);
  await store.releaseProof(first);
  const second = await store.reserveProof("proof-r", { now: DAY });
  assert.ok(second);
  assert.notEqual(second.id, first.id);
  assert.equal(await store.confirmProof(second), true);
  assert.equal(await store.claimProof("proof-r"), false);
  assert.equal(await store.reserveProof("proof-r", { now: DAY }), null);
});

await ok("kv replay: expired reservation frees the proof", async () => {
  const store = createKvAgentStore(fakeKv());
  const first = await store.reserveProof("proof-x", { now: DAY, ttlSeconds: 60 });
  assert.ok(first);
  const later = new Date(DAY.getTime() + 61_000);
  const second = await store.reserveProof("proof-x", { now: later });
  assert.ok(second, "expired hold must not block a new reservation");
});

await ok("kv replay: earlier visible reservation wins (earliest-wins)", async () => {
  const kv = fakeKv();
  // Seed a competing reservation created before ours.
  kv.data.set(
    "replay-res:proof-e:aaa-earlier",
    JSON.stringify({
      state: "reserved",
      reservationId: "aaa-earlier",
      createdAt: DAY.getTime() - 1000,
      expiresAt: DAY.getTime() + 300_000,
    })
  );
  const store = createKvAgentStore(kv);
  assert.equal(await store.reserveProof("proof-e", { now: DAY }), null);
});

await ok("kv spend: concurrent records never lose updates (append-only entries)", async () => {
  const store = createKvAgentStore(fakeKv());
  await Promise.all(
    Array.from({ length: 10 }, () => store.recordSpendUsd(0.5, DAY))
  );
  assert.equal(await store.spentTodayUsd(DAY), 5);
  assert.equal(
    await store.spentTodayUsd(new Date("2026-12-31T10:00:00Z")),
    0,
    "spend is day-scoped"
  );
});

await ok("kv spend: legacy aggregate is a base, entries add without double-count", async () => {
  const kv = fakeKv();
  kv.data.set("spend:2026-12-30", "4.5"); // pre-reservation ledger value
  const store = createKvAgentStore(kv);
  assert.equal(await store.spentTodayUsd(DAY), 4.5);
  await store.recordSpendUsd(1.5, DAY);
  assert.equal(await store.spentTodayUsd(DAY), 6);
});

await ok("kv spend: reserve holds cap, release frees, confirm idempotent", async () => {
  const store = createKvAgentStore(fakeKv());
  const hold = await store.reserveSpend(20, 25, { now: DAY });
  assert.ok(hold);
  assert.equal(await store.spentTodayUsd(DAY), 20, "hold counts against cap");
  assert.equal(
    await store.reserveSpend(10, 25, { now: DAY }),
    null,
    "20 held + 10 would exceed the $25 cap"
  );
  await store.releaseSpend(hold);
  assert.equal(await store.spentTodayUsd(DAY), 0, "release frees headroom");

  const hold2 = await store.reserveSpend(10, 25, { now: DAY });
  assert.ok(hold2);
  assert.equal(await store.confirmSpend(hold2), true);
  assert.equal(await store.spentTodayUsd(DAY), 10);
  assert.equal(await store.confirmSpend(hold2), true, "re-confirm is safe");
  assert.equal(await store.spentTodayUsd(DAY), 10, "never double-counted");
  await store.releaseSpend(hold2);
  assert.equal(
    await store.spentTodayUsd(DAY),
    10,
    "release after confirm does not erase confirmed spend"
  );
});

await ok("kv spend: expired reservation frees cap headroom", async () => {
  const store = createKvAgentStore(fakeKv());
  const hold = await store.reserveSpend(24, 25, { now: DAY, ttlSeconds: 60 });
  assert.ok(hold);
  const later = new Date(DAY.getTime() + 61_000);
  assert.equal(await store.spentTodayUsd(later), 0);
  const next = await store.reserveSpend(24, 25, { now: later });
  assert.ok(next, "expired hold must not block new spend");
});

await ok("kv spend: invalid amounts rejected", async () => {
  const store = createKvAgentStore(fakeKv());
  await assert.rejects(() => store.reserveSpend(0, 25, { now: DAY }), RangeError);
  await assert.rejects(() => store.reserveSpend(-1, 25, { now: DAY }), RangeError);
  await assert.rejects(
    () => store.reserveSpend(Number.NaN, 25, { now: DAY }),
    RangeError
  );
});

await ok("kv without list: degraded legacy fallback still claims + records", async () => {
  const data = new Map<string, string>();
  const noListKv: KvLike = {
    async get(k) {
      return data.get(k) ?? null;
    },
    async put(k, v) {
      data.set(k, v);
    },
  };
  const store = createKvAgentStore(noListKv);
  assert.equal(await store.claimProof("proof-nl"), true);
  assert.equal(await store.claimProof("proof-nl"), false);
  await store.recordSpendUsd(3, DAY);
  await store.recordSpendUsd(1.5, DAY);
  assert.equal(await store.spentTodayUsd(DAY), 4.5);
  const hold = await store.reserveSpend(10, 25, { now: DAY });
  assert.ok(hold);
  assert.equal(await store.confirmSpend(hold), true);
  assert.equal(await store.confirmSpend(hold), true);
  assert.equal(await store.spentTodayUsd(DAY), 14.5, "confirm folds in exactly once");
});

await ok("memory store: replay + spend reservation semantics match KV store", async () => {
  const store = createMemoryAgentStore();
  assert.equal(await store.claimProof("p1"), true);
  assert.equal(await store.claimProof("p1"), false);

  const hold = await store.reserveSpend(20, 25, { now: DAY });
  assert.ok(hold);
  assert.equal(await store.spentTodayUsd(DAY), 20);
  assert.equal(await store.reserveSpend(10, 25, { now: DAY }), null);
  await store.releaseSpend(hold);
  assert.equal(await store.spentTodayUsd(DAY), 0);

  const hold2 = await store.reserveSpend(10, 25, { now: DAY });
  assert.ok(hold2);
  await store.confirmSpend(hold2);
  await store.confirmSpend(hold2);
  assert.equal(await store.spentTodayUsd(DAY), 10);

  const proofHold = await store.reserveProof("p2", { now: DAY, ttlSeconds: 60 });
  assert.ok(proofHold);
  assert.equal(await store.reserveProof("p2", { now: DAY }), null);
  const later = new Date(DAY.getTime() + 61_000);
  assert.ok(await store.reserveProof("p2", { now: later }), "expiry frees proof");
});

await ok(
  "KNOWN LIMITATION: stale KV reads can double-claim (eventual consistency)",
  async () => {
    // Simulate two regions whose reads never see each other's writes:
    // final-claim reads always return the cached pre-write null and
    // reservation lists are empty. Both claims succeed — this is the
    // documented race a Durable Object would close (docs/threat-model.md).
    // Facilitator settlement remains the final arbiter on-chain.
    const backing = fakeKv();
    const staleKv: KvLike = {
      async get(k) {
        if (k.startsWith("replay:")) return null; // stale cached read
        return backing.get(k);
      },
      put: (k, v, opts) => backing.put(k, v, opts),
      delete: (k) => backing.delete!(k),
      async list() {
        return { keys: [], list_complete: true }; // reservations invisible
      },
    };
    const regionA = createKvAgentStore(staleKv);
    const regionB = createKvAgentStore(staleKv);
    assert.equal(await regionA.claimProof("proof-race"), true);
    assert.equal(
      await regionB.claimProof("proof-race"),
      true,
      "pinned limitation: invisible writes cannot be arbitrated over KV"
    );
  }
);

/* ---------------- concurrency: parallel claims / spend ----------------- */
/**
 * Simulated Durable Object namespace: one instance, RPC calls serialized
 * through a queue (the DO input-gate guarantee), core mutations persisted
 * to a Map with an artificial delay so any interleaving bug would show.
 * The real DO (worker/agent-store-do.ts) hosts the same AgentStoreCore.
 */
function fakeDoNamespace(): DurableObjectNamespaceLike & {
  persisted: Map<string, string>;
} {
  const persisted = new Map<string, string>();
  let core = new AgentStoreCore();
  let chain: Promise<unknown> = Promise.resolve();
  const run = <T,>(op: () => { writes: { key: string; value: string | null }[] } & T) => {
    const task = chain.then(async () => {
      const result = op();
      // Delayed persistence: if calls could interleave here, parallel
      // reservations would overshoot — serialization must prevent that.
      await new Promise((r) => setTimeout(r, Math.random() * 3));
      for (const w of result.writes) {
        if (w.value === null) persisted.delete(w.key);
        else persisted.set(w.key, w.value);
      }
      return result;
    });
    chain = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  };
  const stub: AgentStoreDoStub = {
    reserveProof: async (proofId, ttl, nowMs) =>
      (await run(() => core.reserveProof(proofId, nowMs ?? Date.now(), ttl)))
        .reservation,
    confirmProof: async (res, nowMs) =>
      (await run(() => core.confirmProof(res, nowMs ?? Date.now()))).ok,
    releaseProof: async (res) => {
      await run(() => core.releaseProof(res));
    },
    claimProof: async (proofId, ttl, nowMs) =>
      (await run(() => core.claimProof(proofId, nowMs ?? Date.now(), ttl))).ok,
    spentTodayUsd: async (nowMs) => {
      const now = nowMs ?? Date.now();
      return core.spentTodayUsd(new Date(now).toISOString().slice(0, 10), now);
    },
    recordSpendUsd: async (amountUsd, nowMs) => {
      await run(() => core.recordSpendUsd(amountUsd, nowMs ?? Date.now()));
    },
    reserveSpend: async (amountUsd, capUsd, ttl, nowMs) =>
      (await run(() => core.reserveSpend(amountUsd, capUsd, nowMs ?? Date.now(), ttl)))
        .reservation,
    confirmSpend: async (res, nowMs) =>
      (await run(() => core.confirmSpend(res, nowMs ?? Date.now()))).ok,
    releaseSpend: async (res) => {
      await run(() => core.releaseSpend(res));
    },
    checkRateLimit: async (bucketKey, limit, windowSeconds, nowMs) =>
      (
        await run(() =>
          core.checkRateLimit(bucketKey, limit, windowSeconds, nowMs ?? Date.now())
        )
      ).decision,
  };
  return {
    persisted,
    idFromName: (name) => name,
    get: () => stub,
    // Test-only: simulate DO eviction + reload from persisted storage.
    ...({ _evict: () => { core = AgentStoreCore.fromEntries(persisted); } } as object),
  } as DurableObjectNamespaceLike & { persisted: Map<string, string> };
}

async function assertParallelSafety(store: AgentStore, label: string) {
  // 20 parallel reservations of the same proof: exactly one wins.
  const proofResults = await Promise.all(
    Array.from({ length: 20 }, () => store.reserveProof("proof-parallel", { now: DAY }))
  );
  const winners = proofResults.filter((r) => r !== null);
  assert.equal(winners.length, 1, `${label}: exactly one proof reservation wins`);
  assert.equal(await store.confirmProof(winners[0]!), true);
  assert.equal(
    await store.claimProof("proof-parallel", undefined, { now: DAY }),
    false,
    `${label}: confirmed proof cannot be re-claimed`
  );

  // 20 parallel $2 spend reservations against a $25 cap: exactly 12 fit
  // ($24); the cap is never exceeded, confirmed or pending.
  const spendResults = await Promise.all(
    Array.from({ length: 20 }, () => store.reserveSpend(2, 25, { now: DAY }))
  );
  const holds = spendResults.filter((r) => r !== null);
  assert.equal(holds.length, 12, `${label}: 12 x $2 fits the $25 cap, no more`);
  assert.equal(await store.spentTodayUsd(DAY), 24, `${label}: pending holds count`);
  await Promise.all(holds.map((h) => store.confirmSpend(h!)));
  assert.equal(await store.spentTodayUsd(DAY), 24, `${label}: confirm never double-counts`);
  assert.equal(
    await store.reserveSpend(2, 25, { now: DAY }),
    null,
    `${label}: cap still enforced after parallel confirms`
  );
}

await ok("concurrency (durable-object store): parallel claims one wins, spend never exceeds cap", async () => {
  const store = createDurableObjectAgentStore(fakeDoNamespace());
  assert.equal(store.kind, "durable-object");
  await assertParallelSafety(store, "do");
});

await ok("concurrency (kv store, one isolate): parallel claims one wins, spend never exceeds cap", async () => {
  await assertParallelSafety(createKvAgentStore(fakeKv()), "kv");
});

await ok("concurrency (memory store): parallel claims one wins, spend never exceeds cap", async () => {
  await assertParallelSafety(createMemoryAgentStore(), "memory");
});

await ok("durable-object core: persisted writes rebuild identical state (eviction reload)", async () => {
  const ns = fakeDoNamespace() as DurableObjectNamespaceLike & {
    persisted: Map<string, string>;
    _evict: () => void;
  };
  const store = createDurableObjectAgentStore(ns);
  const proof = await store.reserveProof("proof-persist", { now: DAY });
  assert.ok(proof);
  await store.confirmProof(proof);
  const hold = await store.reserveSpend(7.5, 25, { now: DAY });
  assert.ok(hold);
  await store.confirmSpend(hold);
  assert.ok(ns.persisted.size >= 2, "mutations were persisted");
  ns._evict();
  assert.equal(
    await store.claimProof("proof-persist", undefined, { now: DAY }),
    false,
    "confirmed proof survives reload"
  );
  assert.equal(await store.spentTodayUsd(DAY), 7.5, "confirmed spend survives reload");
  assert.equal(
    await store.reserveSpend(20, 25, { now: DAY }),
    null,
    "cap accounting survives reload"
  );
});

await ok("rate limit (do): parallel burst admits exactly the limit, 429 retry-after", async () => {
  const store = createDurableObjectAgentStore(fakeDoNamespace());
  const results = await Promise.all(
    Array.from({ length: 20 }, () => store.checkRateLimit("judge:abc", 3, 60, DAY))
  );
  assert.equal(results.filter((r) => r.allowed).length, 3);
  const refused = results.find((r) => !r.allowed)!;
  assert.ok(refused.retryAfterSeconds >= 1 && refused.retryAfterSeconds <= 60);
  // Distinct bucket + next window are independent.
  assert.equal((await store.checkRateLimit("judge:other", 3, 60, DAY)).allowed, true);
  const nextWindow = new Date(DAY.getTime() + 61_000);
  assert.equal((await store.checkRateLimit("judge:abc", 3, 60, nextWindow)).allowed, true);
});

await ok("rate limit (kv + memory): fixed window enforced, buckets independent", async () => {
  for (const store of [createKvAgentStore(fakeKv()), createMemoryAgentStore()]) {
    assert.equal((await store.checkRateLimit("pilot:x", 2, 60, DAY)).allowed, true);
    assert.equal((await store.checkRateLimit("pilot:x", 2, 60, DAY)).allowed, true);
    const third = await store.checkRateLimit("pilot:x", 2, 60, DAY);
    assert.equal(third.allowed, false, `${store.kind} refuses over limit`);
    assert.ok(third.retryAfterSeconds >= 1);
    assert.equal((await store.checkRateLimit("pilot:y", 2, 60, DAY)).allowed, true);
  }
});

await ok("rate limit (do): bucket survives eviction reload", async () => {
  const ns = fakeDoNamespace() as DurableObjectNamespaceLike & {
    persisted: Map<string, string>;
    _evict: () => void;
  };
  const store = createDurableObjectAgentStore(ns);
  await store.checkRateLimit("admin:z", 1, 60, DAY);
  ns._evict();
  assert.equal(
    (await store.checkRateLimit("admin:z", 1, 60, DAY)).allowed,
    false,
    "rate-limit count survives reload"
  );
});

console.log(`\n${passed} agent-store tests passed`);
