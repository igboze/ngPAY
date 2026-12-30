/**
 * Offline unit tests for the agent-store reservation pattern.
 * No secrets, no network. Run: npm run test:store
 *
 * Covers reserve-then-confirm for replay proofs and daily spend over a
 * fake Cloudflare KV (get/put/delete/list), the legacy-key compatibility
 * path, the no-list degraded fallback, the in-process memory store, and
 * one explicitly-labelled KNOWN LIMITATION: under stale KV reads the
 * eventual-consistency race remains (see docs/threat-model.md).
 */
import assert from "node:assert";
import {
  createKvAgentStore,
  createMemoryAgentStore,
  type KvLike,
} from "../src/lib/agent-store";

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
  const first = await store.reserveProof("proof-r", { now: DAY });
  assert.ok(first);
  assert.equal(await store.reserveProof("proof-r", { now: DAY }), null);
  assert.equal(await store.claimProof("proof-r"), false);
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

console.log(`\n${passed} agent-store tests passed`);
