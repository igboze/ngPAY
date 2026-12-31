/**
 * Offline unit tests for sweep recovery (stranded settlements).
 * No secrets, no network. Run: npm run test:recovery
 * (also chained from npm run test:agent so CI cannot skip it).
 *
 * Covers: admin auth fail-closed, explicit-param validation, record
 * lifecycle (pending -> recovered / already_swept, terminal monotonic,
 * immutable binding), KV + no-list + memory stores, retry
 * success/failure/already-swept with an injected invoker, config
 * refusals not consuming attempts, handler recording (incl. deriving
 * the ref when settler_not_configured), and bounded auto-retry.
 */
import assert from "node:assert";
import {
  authorizeAdminRequest,
  loadAdminAuthConfig,
} from "../src/lib/agent-security";
import type { KvLike } from "../src/lib/agent-store";
import {
  deriveSettlementRef,
  type SweepInvokeArgs,
} from "../src/lib/executed-split";
import {
  createKvSweepRecoveryStore,
  createMemorySweepRecoveryStore,
  ensurePendingSweepRecord,
  maybeAutoRetryOldestPending,
  parseRescueParams,
  parseSweepRecoveryParams,
  rescueMismatchedSettlement,
  recordSweepOutcome,
  recordSweepOutcomeSafe,
  retryPendingSweeps,
  retrySweepRecovery,
  SweepRecoveryConflictError,
  SweepRecoveryValidationError,
  type SweepRecoveryParams,
} from "../src/lib/sweep-recovery";

let passed = 0;
async function ok(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

const ROUTER = "CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP";
const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const SETTLER_ENV = { NGPAY_SETTLER_SECRET: "SFAKE-SETTLER-SECRET-NOT-REAL" };
const T0 = new Date("2026-12-30T12:00:00Z");
const later = (ms: number) => new Date(T0.getTime() + ms);

// Shape of the known stranded settlement (docs/x402-mcp.md): ref must be
// exactly what deriveSettlementRef produces for that settlement.
const stranded: SweepRecoveryParams = {
  settlementRef: "d7fe0a3e2a0d01310c04181273ecd0accfe95e5a76c8b5d7f49947c85d75d590",
  linkId: "1002",
  asset: USDC,
  amountAtomic: "1000000",
  settlementTxHash:
    "0550ffcadc44468e949da792d2633128d4a905e8caf005991066ff511904fd1d",
  routerContractId: ROUTER,
};

function paramsFor(refChar: string, createdOffset = 0): SweepRecoveryParams {
  void createdOffset;
  return {
    settlementRef: refChar.repeat(64),
    linkId: "1002",
    asset: USDC,
    amountAtomic: "1000000",
    settlementTxHash: "a".repeat(64),
    routerContractId: ROUTER,
  };
}

type FakeKv = KvLike & {
  data: Map<string, string>;
  putOpts: Map<string, { expirationTtl?: number } | undefined>;
};

function fakeKv(withList = true): FakeKv {
  const data = new Map<string, string>();
  const putOpts = new Map<string, { expirationTtl?: number } | undefined>();
  const kv: KvLike = {
    async get(k) {
      return data.get(k) ?? null;
    },
    async put(k, v, opts) {
      data.set(k, v);
      putOpts.set(k, opts);
    },
    async delete(k) {
      data.delete(k);
    },
    ...(withList
      ? {
          async list({ prefix }: { prefix: string }) {
            return {
              keys: [...data.keys()]
                .filter((k) => k.startsWith(prefix))
                .sort()
                .map((name) => ({ name })),
              list_complete: true,
            };
          },
        }
      : {}),
  };
  return Object.assign(kv, { data, putOpts });
}

function successInvoker(seen: SweepInvokeArgs[] = []) {
  return async (args: SweepInvokeArgs) => {
    seen.push(args);
    const total = BigInt(args.amountAtomic);
    const toYield = (total * 2500n) / 10_000n;
    const toSpend = (total * 1500n) / 10_000n;
    return {
      hash: "sweephash-recovery-1",
      returnValue: {
        link_id: BigInt(args.linkId),
        total_amount: total,
        to_wallet: total - toYield - toSpend,
        to_yield: toYield,
        to_spend: toSpend,
      },
    };
  };
}

/* ------------------------------ admin auth ------------------------------ */

await ok("admin auth: unset key fails closed with 503, never public", () => {
  const cfg = loadAdminAuthConfig({});
  assert.equal(authorizeAdminRequest(cfg, null).status, 503);
  assert.equal(authorizeAdminRequest(cfg, "Bearer anything").status, 503);
  assert.equal(
    authorizeAdminRequest(cfg, "Bearer anything").code,
    "admin_auth_not_configured"
  );
  // Whitespace-only counts as unset.
  assert.equal(
    authorizeAdminRequest(loadAdminAuthConfig({ NGPAY_ADMIN_API_KEY: "  " }), "Bearer x")
      .status,
    503
  );
});

await ok("admin auth: wrong/missing token 401, correct token allowed", () => {
  const cfg = loadAdminAuthConfig({ NGPAY_ADMIN_API_KEY: "admin-test-key" });
  assert.equal(authorizeAdminRequest(cfg, null).status, 401);
  assert.equal(authorizeAdminRequest(cfg, "Bearer wrong").status, 401);
  assert.equal(authorizeAdminRequest(cfg, "admin-test-key").status, 401);
  assert.equal(authorizeAdminRequest(cfg, "Bearer admin-test-key").allowed, true);
});

/* ----------------------------- validation ------------------------------- */

await ok("explicit params: stranded settlement shape validates + ref derivation matches", () => {
  const parsed = parseSweepRecoveryParams({ ...stranded, linkId: 1002 });
  assert.deepEqual(parsed, stranded);
  assert.equal(
    deriveSettlementRef({
      settlementTxHash: stranded.settlementTxHash as string,
      linkId: stranded.linkId,
      asset: stranded.asset,
      amountAtomic: stranded.amountAtomic,
      routerContractId: stranded.routerContractId,
    }),
    stranded.settlementRef,
    "documented stranded ref is the deterministic derivation"
  );
  // Router defaults to the configured router when omitted.
  const { routerContractId: _omit, ...withoutRouter } = stranded;
  assert.equal(parseSweepRecoveryParams(withoutRouter).routerContractId, ROUTER);
});

await ok("explicit params: malformed values refused", () => {
  const bad: Array<Record<string, unknown>> = [
    { ...stranded, settlementRef: "xyz" },
    { ...stranded, settlementRef: "d7fe" },
    { ...stranded, linkId: "0" },
    { ...stranded, linkId: "-1" },
    { ...stranded, linkId: "10.5" },
    { ...stranded, asset: "GATRDGJZBVX3F5C7HV2OECIOO2EBQF7XZU7GC75H2VETMFY3D4IL7W7T" },
    { ...stranded, asset: "USDC" },
    { ...stranded, amountAtomic: "0" },
    { ...stranded, amountAtomic: "-100" },
    { ...stranded, amountAtomic: "1.5" },
    { ...stranded, amountAtomic: "1e6" },
    { ...stranded, settlementTxHash: "nothex" },
    { ...stranded, routerContractId: "nope" },
    {},
  ];
  for (const input of bad) {
    assert.throws(
      () => parseSweepRecoveryParams(input),
      SweepRecoveryValidationError,
      JSON.stringify(input)
    );
  }
});

/* ------------------------------ lifecycle ------------------------------- */

await ok("lifecycle: pending -> failed attempts -> recovered (terminal, monotonic)", async () => {
  const store = createMemorySweepRecoveryStore();
  const { record, created } = await ensurePendingSweepRecord(store, stranded, {
    now: T0,
  });
  assert.equal(created, true);
  assert.equal(record.status, "pending");
  assert.equal(record.attempts, 0);

  // Idempotent ensure keeps history.
  const again = await ensurePendingSweepRecord(store, stranded, { now: later(1000) });
  assert.equal(again.created, false);
  assert.equal(again.record.createdAt, record.createdAt);

  // settler_not_configured does not consume an attempt.
  const unconfigured = await recordSweepOutcome(
    store,
    stranded,
    {
      executed: false,
      reason: "settler_not_configured",
      detail: "not set",
      settlementRef: stranded.settlementRef,
    },
    { now: later(2000) }
  );
  assert.equal(unconfigured?.status, "pending");
  assert.equal(unconfigured?.attempts, 0);
  assert.equal(unconfigured?.lastReason, "settler_not_configured");

  // sweep_failed consumes an attempt, stays pending.
  const failed = await recordSweepOutcome(
    store,
    stranded,
    {
      executed: false,
      reason: "sweep_failed",
      detail: "rpc down",
      settlementRef: stranded.settlementRef,
    },
    { now: later(3000) }
  );
  assert.equal(failed?.attempts, 1);
  assert.equal(failed?.lastAttemptAt, later(3000).toISOString());

  // sweep_unconfirmed keeps the submitted hash for reconciliation.
  const unconfirmed = await recordSweepOutcome(
    store,
    stranded,
    {
      executed: false,
      reason: "sweep_unconfirmed",
      detail: "poll timeout",
      settlementRef: stranded.settlementRef,
      sweepTxHash: "pendinghash",
    },
    { now: later(4000) }
  );
  assert.equal(unconfirmed?.attempts, 2);
  assert.equal(unconfirmed?.sweepTxHash, "pendinghash");

  // Confirmed sweep recovers with breakdown.
  const recovered = await recordSweepOutcome(
    store,
    stranded,
    {
      executed: true,
      sweepTxHash: "sweephash-recovery-1",
      sweepExplorerUrl: "https://example.invalid/tx",
      settlementRef: stranded.settlementRef,
      breakdown: {
        linkId: "1002",
        totalAtomic: "1000000",
        toWalletAtomic: "600000",
        toYieldAtomic: "250000",
        toSpendAtomic: "150000",
      },
    },
    { now: later(5000) }
  );
  assert.equal(recovered?.status, "recovered");
  assert.equal(recovered?.attempts, 3);
  assert.equal(recovered?.breakdown?.toWalletAtomic, "600000");
  assert.ok(recovered?.recoveredAt);

  // A late pending outcome cannot regress a terminal record.
  const regressed = await recordSweepOutcome(
    store,
    stranded,
    {
      executed: false,
      reason: "sweep_failed",
      detail: "stale write",
      settlementRef: stranded.settlementRef,
    },
    { now: later(6000) }
  );
  assert.equal(regressed?.status, "recovered");
  assert.equal((await store.get(stranded.settlementRef))?.status, "recovered");
});

await ok("lifecycle: already_swept is a terminal success state", async () => {
  const store = createMemorySweepRecoveryStore();
  const rec = await recordSweepOutcome(store, paramsFor("b"), {
    executed: false,
    reason: "already_swept",
    detail: "ref recorded",
    settlementRef: "b".repeat(64),
  });
  assert.equal(rec?.status, "already_swept");
  assert.ok(rec?.recoveredAt);
  // Non-recordable reasons persist nothing.
  for (const reason of ["mock_mode", "no_link", "missing_settlement_tx", "mainnet_refused"] as const) {
    const none = await recordSweepOutcome(store, paramsFor("c"), {
      executed: false,
      reason,
      detail: "n/a",
    });
    assert.equal(none, null, reason);
  }
  assert.equal(await store.get("c".repeat(64)), null);
});

await ok("binding is immutable: conflicting params for a ref are refused", async () => {
  const store = createMemorySweepRecoveryStore();
  await ensurePendingSweepRecord(store, stranded, { now: T0 });
  await assert.rejects(
    ensurePendingSweepRecord(store, { ...stranded, amountAtomic: "2000000" }),
    SweepRecoveryConflictError
  );
  await assert.rejects(
    retrySweepRecovery(
      store,
      { ...stranded, linkId: "1001" },
      { env: SETTLER_ENV, invoke: successInvoker() }
    ),
    SweepRecoveryConflictError
  );
  // Original binding untouched.
  assert.equal((await store.get(stranded.settlementRef))?.amountAtomic, "1000000");
});

/* -------------------------------- stores -------------------------------- */

await ok("kv store: persists across instances, lists oldest-first, TTL policy", async () => {
  const kv = fakeKv(true);
  const a = createKvSweepRecoveryStore(kv);
  await ensurePendingSweepRecord(a, paramsFor("1"), { now: later(2000) });
  await ensurePendingSweepRecord(a, paramsFor("2"), { now: T0 });
  await recordSweepOutcome(a, paramsFor("3"), {
    executed: false,
    reason: "already_swept",
    detail: "done",
    settlementRef: "3".repeat(64),
  });

  const b = createKvSweepRecoveryStore(kv); // fresh instance, same KV
  assert.equal((await b.get("1".repeat(64)))?.status, "pending");
  const pending = await b.list({ status: "pending" });
  assert.deepEqual(
    pending.map((r) => r.settlementRef),
    ["2".repeat(64), "1".repeat(64)],
    "oldest first"
  );
  assert.equal((await b.list()).length, 3);
  // Pending never expires; terminal records carry a TTL.
  assert.equal(kv.putOpts.get(`sweep-recovery:${"1".repeat(64)}`), undefined);
  assert.ok(
    (kv.putOpts.get(`sweep-recovery:${"3".repeat(64)}`)?.expirationTtl ?? 0) > 0
  );
});

await ok("kv store without list: index fallback still lists records", async () => {
  const kv = fakeKv(false);
  const store = createKvSweepRecoveryStore(kv);
  await ensurePendingSweepRecord(store, paramsFor("4"), { now: T0 });
  await ensurePendingSweepRecord(store, paramsFor("5"), { now: later(1000) });
  assert.equal((await store.list({ status: "pending" })).length, 2);
  assert.equal((await store.get("4".repeat(64)))?.linkId, "1002");
});

/* --------------------------------- retry -------------------------------- */

await ok("retry: explicit stranded params recover via injected invoker, same ref", async () => {
  const store = createMemorySweepRecoveryStore();
  const seen: SweepInvokeArgs[] = [];
  const outcome = await retrySweepRecovery(store, stranded, {
    env: SETTLER_ENV,
    invoke: successInvoker(seen),
    origin: "admin_explicit",
    now: T0,
  });
  assert.equal(outcome.executed, true);
  assert.equal(outcome.terminal, true);
  assert.equal(outcome.record.status, "recovered");
  assert.equal(outcome.record.origin, "admin_explicit");
  assert.equal(outcome.breakdown?.toWalletAtomic, "600000");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].settlementRef, stranded.settlementRef);
  assert.equal(seen[0].linkId, "1002");
  assert.equal(seen[0].amountAtomic, "1000000");
  assert.ok(!JSON.stringify(outcome).includes("SFAKE"), "secret never in outcome");

  // Second retry: terminal success, invoker untouched (no double-pay path).
  const again = await retrySweepRecovery(store, stranded, {
    env: SETTLER_ENV,
    invoke: successInvoker(seen),
  });
  assert.equal(again.skipped, "already_terminal");
  assert.equal(again.terminal, true);
  assert.equal(seen.length, 1);
});

await ok("retry: failure stays pending with attempt counted, later retry succeeds", async () => {
  const store = createMemorySweepRecoveryStore();
  let calls = 0;
  const flaky = async (args: SweepInvokeArgs) => {
    calls++;
    if (calls === 1) throw new Error("RPC unavailable");
    return successInvoker()(args);
  };
  const first = await retrySweepRecovery(store, paramsFor("6"), {
    env: SETTLER_ENV,
    invoke: flaky,
    now: T0,
  });
  assert.equal(first.executed, false);
  assert.equal(first.terminal, false);
  assert.equal(first.reason, "sweep_failed");
  assert.equal(first.record.attempts, 1);

  const second = await retrySweepRecovery(store, paramsFor("6"), {
    env: SETTLER_ENV,
    invoke: flaky,
    now: later(61_000),
  });
  assert.equal(second.executed, true);
  assert.equal(second.record.attempts, 2);
  assert.equal(second.record.status, "recovered");
});

await ok("retry: already-swept on-chain resolves to terminal success", async () => {
  const store = createMemorySweepRecoveryStore();
  const outcome = await retrySweepRecovery(store, paramsFor("7"), {
    env: SETTLER_ENV,
    invoke: async () => {
      throw new Error("simulation failed: Error(Contract, #10)");
    },
  });
  assert.equal(outcome.executed, false);
  assert.equal(outcome.terminal, true);
  assert.equal(outcome.reason, "already_swept");
  assert.equal(outcome.record.status, "already_swept");
});

await ok("retry: settler unset / mainnet refuse before invoker, attempt not consumed", async () => {
  const store = createMemorySweepRecoveryStore();
  let calls = 0;
  const invoke = async (args: SweepInvokeArgs) => {
    calls++;
    return successInvoker()(args);
  };
  const unset = await retrySweepRecovery(store, stranded, { env: {}, invoke });
  assert.equal(unset.reason, "settler_not_configured");
  assert.equal(unset.record.status, "pending");
  assert.equal(unset.record.attempts, 0);

  const mainnet = await retrySweepRecovery(store, stranded, {
    env: { ...SETTLER_ENV, NEXT_PUBLIC_STELLAR_NETWORK: "mainnet" },
    invoke,
  });
  assert.equal(mainnet.reason, "mainnet_refused");
  assert.equal(mainnet.record.attempts, 0);
  assert.equal(calls, 0, "invoker never touched on config refusal");
});

await ok("retry_all: bounded, oldest first, sequential", async () => {
  const store = createMemorySweepRecoveryStore();
  for (const [i, ch] of ["8", "9", "a"].entries()) {
    await ensurePendingSweepRecord(store, paramsFor(ch), { now: later(i * 1000) });
  }
  const seen: SweepInvokeArgs[] = [];
  const outcomes = await retryPendingSweeps(store, {
    limit: 2,
    env: SETTLER_ENV,
    invoke: successInvoker(seen),
  });
  assert.equal(outcomes.length, 2);
  assert.deepEqual(
    seen.map((s) => s.settlementRef),
    ["8".repeat(64), "9".repeat(64)]
  );
  assert.equal((await store.list({ status: "pending" })).length, 1);
});

/* --------------------------- handler recording -------------------------- */

await ok("handler recording: settler_not_configured derives ref and persists pending", async () => {
  const store = createMemorySweepRecoveryStore();
  const info = await recordSweepOutcomeSafe({
    store,
    mode: "facilitator",
    linkId: "1002",
    asset: USDC,
    amountAtomic: "1000000",
    settlementTxHash: stranded.settlementTxHash,
    routerContractId: ROUTER,
    result: {
      executed: false,
      reason: "settler_not_configured",
      detail: "not set",
      // no settlementRef — handler path must derive it
    },
    now: T0,
  });
  assert.equal(info.recorded, true);
  assert.equal(info.status, "pending");
  assert.equal(info.settlementRef, stranded.settlementRef);
  assert.equal(info.storeKind, "memory");
  assert.equal(info.durable, false, "memory fallback labelled non-durable");
  const rec = await store.get(stranded.settlementRef);
  assert.equal(rec?.origin, "x402");
  assert.equal(rec?.attempts, 0);
});

await ok("handler recording: success marks recovered; mock records nothing", async () => {
  const store = createMemorySweepRecoveryStore();
  const info = await recordSweepOutcomeSafe({
    store,
    mode: "facilitator",
    linkId: "1002",
    asset: USDC,
    amountAtomic: "1000000",
    settlementTxHash: stranded.settlementTxHash,
    routerContractId: ROUTER,
    result: {
      executed: true,
      sweepTxHash: "sweephash-recovery-1",
      sweepExplorerUrl: "https://example.invalid/tx",
      settlementRef: stranded.settlementRef,
      breakdown: {
        linkId: "1002",
        totalAtomic: "1000000",
        toWalletAtomic: "600000",
        toYieldAtomic: "250000",
        toSpendAtomic: "150000",
      },
    },
  });
  assert.equal(info.status, "recovered");

  const mock = await recordSweepOutcomeSafe({
    store,
    mode: "mock",
    linkId: "1002",
    asset: USDC,
    amountAtomic: "1000000",
    settlementTxHash: null,
    result: { executed: false, reason: "mock_mode", detail: "mock" },
  });
  assert.equal(mock.recorded, false);
  assert.equal((await store.list()).length, 1);
});

/* ------------------------------ auto-retry ------------------------------ */

await ok("auto-retry: oldest eligible only, cooldown + exclude + caps respected", async () => {
  const store = createMemorySweepRecoveryStore();
  // Oldest: attempted just now (inside cooldown) -> skipped.
  await recordSweepOutcome(
    store,
    paramsFor("d"),
    { executed: false, reason: "sweep_failed", detail: "x", settlementRef: "d".repeat(64) },
    { now: T0 }
  );
  // Next: never attempted -> eligible.
  await ensurePendingSweepRecord(store, paramsFor("e"), { now: later(1000) });
  // Newest: also eligible but only one per call.
  await ensurePendingSweepRecord(store, paramsFor("f"), { now: later(2000) });

  const seen: SweepInvokeArgs[] = [];
  const outcome = await maybeAutoRetryOldestPending({
    store,
    env: SETTLER_ENV,
    invoke: successInvoker(seen),
    now: later(30_000), // d still cooling down
  });
  assert.equal(outcome?.record.settlementRef, "e".repeat(64));
  assert.equal(outcome?.terminal, true);
  assert.equal(seen.length, 1, "exactly one auto-retry per call");

  // Excluding the current settlement skips it.
  const excluded = await maybeAutoRetryOldestPending({
    store,
    env: SETTLER_ENV,
    invoke: successInvoker(seen),
    excludeSettlementRef: "f".repeat(64),
    now: later(30_000),
  });
  assert.equal(excluded, null);
});

await ok("auto-retry: disabled / unconfigured / exhausted / failure never throws", async () => {
  const store = createMemorySweepRecoveryStore();
  await ensurePendingSweepRecord(store, paramsFor("0"), { now: T0 });

  assert.equal(
    await maybeAutoRetryOldestPending({
      store,
      env: { ...SETTLER_ENV, SWEEP_RECOVERY_AUTO_RETRY: "false" },
      invoke: successInvoker(),
    }),
    null
  );
  assert.equal(
    await maybeAutoRetryOldestPending({ store, env: {}, invoke: successInvoker() }),
    null,
    "no settler secret -> no auto-retry"
  );

  // Failing invoker: outcome returned, record stays pending, no throw.
  const failed = await maybeAutoRetryOldestPending({
    store,
    env: SETTLER_ENV,
    invoke: async () => {
      throw new Error("RPC unavailable");
    },
    now: later(120_000),
  });
  assert.equal(failed?.terminal, false);
  assert.equal(failed?.reason, "sweep_failed");

  // Exhausted attempts: auto-retry stops (admin retry still allowed).
  const exhausted = createMemorySweepRecoveryStore();
  const rec = await ensurePendingSweepRecord(exhausted, paramsFor("1"), { now: T0 });
  await exhausted.put({ ...rec.record, attempts: 10, lastAttemptAt: T0.toISOString() });
  assert.equal(
    await maybeAutoRetryOldestPending({
      store: exhausted,
      env: SETTLER_ENV,
      invoke: successInvoker(),
      now: later(3_600_000),
    }),
    null
  );
  const manual = await retrySweepRecovery(exhausted, paramsFor("1"), {
    env: SETTLER_ENV,
    invoke: successInvoker(),
  });
  assert.equal(manual.executed, true, "admin retry is not attempt-capped");
});


/* ---------------- mismatched-asset rescue ---------------- */
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const rescueInput = {
  originalLinkId: "1001",
  destinationLinkId: "1002",
  asset: USDC,
  amountAtomic: "1000000",
  settlementTxHash: "84abe7a266b263ec22c3a6a7750c4044431fe2524743309de8ed84868fc9883c",
  routerContractId: ROUTER,
};
const rescueLinks = async (id: string) =>
  id === "1001"
    ? { asset: XLM_SAC, active: true }
    : { asset: USDC, active: true, splitBps: { wallet: 6000, savings: 2500, spend: 1500 } };

await ok("rescue: validation refuses same-link, missing tx, bad amount", async () => {
  assert.throws(() => parseRescueParams({ ...rescueInput, destinationLinkId: "1001" }), SweepRecoveryValidationError);
  assert.throws(() => parseRescueParams({ ...rescueInput, settlementTxHash: "" }), SweepRecoveryValidationError);
  assert.throws(() => parseRescueParams({ ...rescueInput, amountAtomic: "0" }), SweepRecoveryValidationError);
  assert.equal(parseRescueParams(rescueInput).originalLinkId, "1001");
});

await ok("rescue: sweeps to destination link under original-binding ref, idempotent", async () => {
  const store = createMemorySweepRecoveryStore();
  const seen: SweepInvokeArgs[] = [];
  const outcome = await rescueMismatchedSettlement(store, parseRescueParams(rescueInput), {
    getLink: rescueLinks, env: SETTLER_ENV, invoke: successInvoker(seen), now: T0,
  });
  assert.equal(outcome.executed, true);
  assert.equal(outcome.record.linkId, "1002");
  assert.equal(outcome.record.originalLinkId, "1001");
  assert.equal(outcome.record.origin, "admin_rescue");
  const expectedRef = deriveSettlementRef({
    settlementTxHash: rescueInput.settlementTxHash, linkId: "1001",
    asset: USDC, amountAtomic: "1000000", routerContractId: ROUTER,
  });
  assert.equal(outcome.record.settlementRef, expectedRef);
  assert.equal(seen[0].linkId, "1002", "sweep aimed at destination link");
  assert.equal(seen[0].settlementRef, expectedRef);
  // Already-rescued: second call terminal, invoker untouched.
  const again = await rescueMismatchedSettlement(store, parseRescueParams(rescueInput), {
    getLink: rescueLinks, env: SETTLER_ENV, invoke: successInvoker(seen), now: later(1000),
  });
  assert.equal(again.terminal, true);
  assert.equal(again.skipped, "already_terminal");
  assert.equal(seen.length, 1);
});

await ok("rescue: refuses non-mismatch and wrong destination asset before invoker", async () => {
  const store = createMemorySweepRecoveryStore();
  const seen: SweepInvokeArgs[] = [];
  await assert.rejects(
    rescueMismatchedSettlement(store, parseRescueParams(rescueInput), {
      getLink: async () => ({ asset: USDC, active: true }),
      env: SETTLER_ENV, invoke: successInvoker(seen),
    }),
    SweepRecoveryValidationError
  );
  await assert.rejects(
    rescueMismatchedSettlement(store, parseRescueParams(rescueInput), {
      getLink: async (id) => ({ asset: XLM_SAC, active: true }),
      env: SETTLER_ENV, invoke: successInvoker(seen),
    }),
    SweepRecoveryValidationError
  );
  assert.equal(seen.length, 0, "invoker never touched on refused rescue");
});

console.log(`\n${passed} sweep-recovery tests passed`);
