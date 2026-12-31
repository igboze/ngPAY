/**
 * Unit tests for agent-payments core (no secrets, no network).
 * Run: npm run test:agent
 */
import assert from "node:assert";
import {
  _resetReplayForTests,
  _resetSpendForTests,
  buildPaymentRequirements,
  checkBudgetProposalGuardrails,
  checkSpendGuardrails,
  claimProofId,
  decodeHeader,
  encodeHeader,
  facilitatorVerifyAndSettle,
  GuardrailError,
  loadAgentPaymentConfig,
  proofIdFor,
  recordSpendUsd,
  splitAtomic,
  usdToAtomic,
  validateQuoteFxInput,
  verifyMockPayment,
  checkSpendGuardrailsAsync,
  claimProofIdAsync,
  confirmAgentPayment,
  recordSpendUsdAsync,
  releaseAgentPayment,
  reserveAgentPayment,
} from "../src/lib/agent-payments";
import {
  authorizeMcpRequest,
  constantTimeEqual,
  FixedWindowRateLimiter,
  loadMcpAuthConfig,
} from "../src/lib/agent-security";
import {
  createKvAgentStore,
  createMemoryAgentStore,
  type KvLike,
} from "../src/lib/agent-store";
import {
  decideSweepAttempt,
  deriveSettlementRef,
  executeSplitAfterSettlement,
  expectedSweepBreakdown,
  isAlreadySweptError,
  parseSweepReturnValue,
  settlementRefBytes,
  type SweepInvokeArgs,
} from "../src/lib/executed-split";

let passed = 0;
function ok(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`ok - ${name}`);
    });
}
function throwsCode(fn: () => void, code: string) {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof GuardrailError, `expected GuardrailError, got ${e}`);
    assert.equal((e as GuardrailError).code, code);
    return;
  }
  assert.fail(`expected throw with code ${code}`);
}

const cfg = loadAgentPaymentConfig({ X402_MODE: "mock" });

await ok("defaults are testnet mock with caps", () => {
  assert.equal(cfg.network, "testnet");
  assert.equal(cfg.mode, "mock");
  assert.equal(cfg.maxPerCallUsd, 5);
  assert.equal(cfg.confirmThresholdUsd, 1);
});

await ok("402 challenge: exact scheme, stellar:testnet, atomic amount", () => {
  const c = buildPaymentRequirements(cfg, {
    payTo: "WTESTADDRESS",
    linkId: "1001",
    resource: "/api/x402/pay/1001",
  });
  assert.equal(c.x402Version, 2);
  assert.equal(c.accepts[0].scheme, "exact");
  assert.equal(c.accepts[0].network, "stellar:testnet");
  assert.equal(c.accepts[0].amount, usdToAtomic(0.1));
  assert.equal(c.accepts[0].payTo, "WTESTADDRESS");
  const round = decodeHeader<typeof c>(encodeHeader(c));
  assert.equal(round.accepts[0].amount, c.accepts[0].amount);
});

await ok("mainnet config refused", () => {
  const bad = loadAgentPaymentConfig({ NEXT_PUBLIC_STELLAR_NETWORK: "mainnet" });
  throwsCode(() => buildPaymentRequirements(bad, { payTo: "G", resource: "/x" }), "mainnet_refused");
  throwsCode(() => checkSpendGuardrails(bad, { amountUsd: 0.1 }), "mainnet_refused");
});

await ok("caps, allowlist, confirm threshold enforced", () => {
  _resetSpendForTests();
  throwsCode(() => checkSpendGuardrails(cfg, { amountUsd: 6, humanConfirmed: true }), "per_call_cap");
  throwsCode(() => checkSpendGuardrails(cfg, { amountUsd: 2 }), "human_confirmation_required");
  checkSpendGuardrails(cfg, { amountUsd: 2, humanConfirmed: true }); // passes
  const allow = loadAgentPaymentConfig({ AGENT_ALLOWLIST_LINK_IDS: "1001" });
  throwsCode(
    () => checkSpendGuardrails(allow, { amountUsd: 0.5, linkId: "2002" }),
    "link_not_allowlisted"
  );
  recordSpendUsd(24.5);
  throwsCode(
    () => checkSpendGuardrails(cfg, { amountUsd: 1, humanConfirmed: true }),
    "daily_cap"
  );
  _resetSpendForTests();
});

await ok("split conserves exact atomic total", () => {
  for (const total of [1n, 3n, 999_999n, 1_000_000n, 123_456_789n]) {
    const s = splitAtomic(total);
    assert.equal(s.wallet + s.savings + s.spend, total);
  }
  const s = splitAtomic(1_000_000n);
  assert.deepEqual([s.wallet, s.savings, s.spend], [600_000n, 250_000n, 150_000n]);
});

await ok("mock payment verify + mismatch rejection", () => {
  const req = buildPaymentRequirements(cfg, { payTo: "WABC", resource: "/r" }).accepts[0];
  const good = { mock: true as const, payer: "GAGENT", amount: req.amount, payTo: "WABC", nonce: "n1" };
  assert.equal(verifyMockPayment(good, req).payer, "GAGENT");
  throwsCode(() => verifyMockPayment({ ...good, amount: "1" }, req), "payment_mismatch");
  throwsCode(() => verifyMockPayment({ hello: 1 }, req), "invalid_mock_payment");
});

await ok("replay: same proof claimed once only", () => {
  _resetReplayForTests();
  const id = proofIdFor({ mock: true, nonce: "abc" });
  assert.equal(claimProofId(id), true);
  assert.equal(claimProofId(id), false);
  assert.notEqual(proofIdFor({ mock: true, nonce: "abd" }), id);
});

await ok("facilitator client: verify then settle (injected fetch)", async () => {
  const live = loadAgentPaymentConfig({
    X402_MODE: "facilitator",
    X402_FACILITATOR_API_KEY: "test-key-not-real",
  });
  const calls: string[] = [];
  const fakeFetch = (async (url: string) => {
    calls.push(String(url));
    const isVerify = String(url).endsWith("/verify");
    return {
      ok: true,
      status: 200,
      json: async () =>
        isVerify
          ? { isValid: true }
          : { success: true, transaction: "abc123", network: "stellar:testnet", payer: "GAGENT" },
    } as Response;
  }) as typeof fetch;
  const req = buildPaymentRequirements(live, { payTo: "WABC", resource: "/r" }).accepts[0];
  const res = await facilitatorVerifyAndSettle(live, { payload: {} }, req, fakeFetch);
  assert.equal(res.success, true);
  assert.equal(res.transaction, "abc123");
  assert.deepEqual(calls.map((c) => c.split("/").pop()), ["verify", "settle"]);
});

await ok("facilitator without key refuses with guidance", async () => {
  const noKey = loadAgentPaymentConfig({ X402_MODE: "facilitator" });
  const req = buildPaymentRequirements(cfg, { payTo: "WABC", resource: "/r" }).accepts[0];
  await assert.rejects(
    () => facilitatorVerifyAndSettle(noKey, {}, req),
    (e: unknown) => e instanceof GuardrailError && e.code === "facilitator_key_missing"
  );
});

await ok("link challenge: payTo is router, attribution in extra", () => {
  const router = "CBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5VK7L";
  const w = "WBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5UAAAAAAAAAAD5FGYI";
  const c = buildPaymentRequirements(cfg, {
    payTo: router,
    linkId: "1001",
    linkAddress: w,
    resource: "/api/x402/pay/1001",
  });
  const a = c.accepts[0];
  assert.equal(a.payTo, router);
  assert.ok(!a.payTo.startsWith("W"), "payTo must not be the muxed W... address");
  assert.equal(a.extra.ngpayLinkId, "1001");
  assert.equal(a.extra.ngpayLinkAddress, w);
  assert.equal(a.extra.ngpaySettlement, "router_attributed_to_link");
  assert.match(a.extra.description, /attributed to link #1001/);
});

await ok("quote_fx input validation", () => {
  assert.deepEqual(validateQuoteFxInput({ amount: 100000, from: "NGN" }), {
    amount: 100000,
    from: "NGN",
  });
  assert.deepEqual(validateQuoteFxInput({ amount: "50", from: "usd" }), {
    amount: 50,
    from: "USD",
  });
  throwsCode(() => validateQuoteFxInput({ amount: "abc" }), "invalid_quote_input");
  throwsCode(() => validateQuoteFxInput({ amount: 100 }), "invalid_quote_input");
  throwsCode(() => validateQuoteFxInput({ amount: -5, from: "USD" }), "invalid_quote_input");
  throwsCode(() => validateQuoteFxInput({ amount: 100, from: "EUR" }), "invalid_quote_input");
});

await ok("budget proposal ceiling separate from payment cap", () => {
  _resetSpendForTests();
  // $100/week proposal: above $5 payment cap, allowed as proposal with confirm.
  checkBudgetProposalGuardrails(cfg, { amountUsd: 100, humanConfirmed: true });
  throwsCode(
    () => checkBudgetProposalGuardrails(cfg, { amountUsd: 100 }),
    "human_confirmation_required"
  );
  throwsCode(
    () => checkBudgetProposalGuardrails(cfg, { amountUsd: 20_000, humanConfirmed: true }),
    "budget_proposal_cap"
  );
  // Payment cap unchanged.
  throwsCode(() => checkSpendGuardrails(cfg, { amountUsd: 100, humanConfirmed: true }), "per_call_cap");
});


await ok("MCP auth: write tools fail closed without MCP_API_KEY", () => {
  const noKey = loadMcpAuthConfig({});
  const d = authorizeMcpRequest(noKey, "Bearer anything", "pay_link");
  assert.equal(d.allowed, false);
  assert.equal(d.status, 503);
  assert.equal(d.code, "mcp_auth_not_configured");
  // Reads also closed by default without key/public-reads.
  assert.equal(authorizeMcpRequest(noKey, null, "fx_guard_status").allowed, false);
  assert.equal(authorizeMcpRequest(noKey, null).allowed, false);
});

await ok("MCP auth: bearer required, wrong key rejected, right key accepted", () => {
  const cfgAuth = loadMcpAuthConfig({ MCP_API_KEY: "test-key-123" });
  assert.equal(authorizeMcpRequest(cfgAuth, null, "pay_link").status, 401);
  assert.equal(authorizeMcpRequest(cfgAuth, "Bearer wrong", "pay_link").status, 401);
  assert.equal(authorizeMcpRequest(cfgAuth, "Bearer test-key-123", "pay_link").allowed, true);
  assert.equal(authorizeMcpRequest(cfgAuth, "Bearer test-key-123", "fx_guard_status").allowed, true);
  assert.equal(authorizeMcpRequest(cfgAuth, null, "fx_guard_status").allowed, false);
  assert.ok(constantTimeEqual("abc", "abc"));
  assert.ok(!constantTimeEqual("abc", "abd"));
  assert.ok(!constantTimeEqual("abc", "abcd"));
});

await ok("MCP auth: public reads opt-in never opens writes", () => {
  const pub = loadMcpAuthConfig({ MCP_PUBLIC_READS: "true" });
  assert.equal(authorizeMcpRequest(pub, null, "fx_guard_status").allowed, true);
  assert.equal(authorizeMcpRequest(pub, null).allowed, true);
  assert.equal(authorizeMcpRequest(pub, null, "create_payment_link").allowed, false);
  assert.equal(authorizeMcpRequest(pub, null, "set_budget").allowed, false);
});

await ok("rate limiter: 429 after limit with retry-after", () => {
  const rl = new FixedWindowRateLimiter(3);
  const now = 1_700_000_000_000;
  assert.equal(rl.check("ip1", now).allowed, true);
  assert.equal(rl.check("ip1", now).allowed, true);
  assert.equal(rl.check("ip1", now).allowed, true);
  const blocked = rl.check("ip1", now);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(rl.check("ip2", now).allowed, true); // per-key isolation
  assert.equal(rl.check("ip1", now + 61_000).allowed, true); // next window
});

function fakeKv(): KvLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(k) { return data.get(k) ?? null; },
    async put(k, v) { data.set(k, v); },
  };
}

await ok("durable store (fake KV): replay claim once-only, spend accumulates, daily reset", async () => {
  const store = createKvAgentStore(fakeKv());
  assert.equal(store.kind, "kv");
  assert.equal(await claimProofIdAsync("proof-abc", store), true);
  assert.equal(await claimProofIdAsync("proof-abc", store), false);
  assert.equal(await claimProofIdAsync("proof-def", store), true);
  // Relative dates: fixed calendar dates collide with "today" when the
  // suite runs on that date (recordSpendUsdAsync above writes to today).
  const day1 = new Date(Date.now() - 2 * 24 * 3600 * 1000);
  const day2 = new Date(Date.now() - 24 * 3600 * 1000);
  await recordSpendUsdAsync(2.5, store);
  // recordSpend uses today; use store directly for date-scoped checks
  await store.recordSpendUsd(3, day1);
  await store.recordSpendUsd(1.5, day1);
  assert.equal(await store.spentTodayUsd(day1), 4.5);
  assert.equal(await store.spentTodayUsd(day2), 0);
});

await ok("async guardrails read durable spend ledger (daily cap)", async () => {
  const store = createMemoryAgentStore();
  await store.recordSpendUsd(24.5);
  await assert.rejects(
    () => checkSpendGuardrailsAsync(cfg, { amountUsd: 1, humanConfirmed: true }, store),
    (e: unknown) => e instanceof GuardrailError && e.code === "daily_cap"
  );
  await checkSpendGuardrailsAsync(cfg, { amountUsd: 0.4, humanConfirmed: true }, store);
});

await ok("memory fallback store works (local dev path)", async () => {
  const store = createMemoryAgentStore();
  assert.equal(store.kind, "memory");
  assert.equal(await store.claimProof("p1"), true);
  assert.equal(await store.claimProof("p1"), false);
});

/* ------------- reserve → settle → confirm/release wiring -------------- */

await ok("reserveAgentPayment: release frees proof + cap; confirm burns both", async () => {
  const store = createMemoryAgentStore();
  const first = await reserveAgentPayment(
    cfg,
    { amountUsd: 0.1, proofId: "proof-wire" },
    store
  );
  assert.ok(first.ok);
  assert.equal(await store.spentTodayUsd(), 0.1, "hold counts against cap pre-settlement");
  // Concurrent duplicate proof: replay rejected, and its spend hold is
  // rolled back (cap not eaten by the rejected attempt).
  const dup = await reserveAgentPayment(
    cfg,
    { amountUsd: 0.1, proofId: "proof-wire" },
    store
  );
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.code, "replay_rejected");
  assert.equal(await store.spentTodayUsd(), 0.1, "rejected replay released its spend hold");
  // Settlement failure path: release frees proof and cap for a retry.
  await releaseAgentPayment(first.reservation);
  assert.equal(await store.spentTodayUsd(), 0);
  const retry = await reserveAgentPayment(
    cfg,
    { amountUsd: 0.1, proofId: "proof-wire" },
    store
  );
  assert.ok(retry.ok, "same proof can retry after a released failure");
  await confirmAgentPayment(retry.reservation);
  await confirmAgentPayment(retry.reservation); // idempotent
  assert.equal(await store.spentTodayUsd(), 0.1, "confirm counts exactly once");
  const replay = await reserveAgentPayment(
    cfg,
    { amountUsd: 0.1, proofId: "proof-wire" },
    store
  );
  assert.equal(replay.ok, false, "confirmed proof can never replay");
});

await ok("reserveAgentPayment: daily cap is the reservation (parallel cannot overshoot)", async () => {
  const store = createMemoryAgentStore();
  // cfg daily cap $25, per-call $5: 10 parallel $5 reservations, 5 fit.
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      reserveAgentPayment(
        cfg,
        { amountUsd: 5, humanConfirmed: true, proofId: `proof-cap-${i}` },
        store
      )
    )
  );
  const okCount = results.filter(
    (r) => r.status === "fulfilled" && r.value.ok
  ).length;
  const capCount = results.filter(
    (r) =>
      r.status === "rejected" &&
      r.reason instanceof GuardrailError &&
      r.reason.code === "daily_cap"
  ).length;
  assert.equal(okCount, 5, "exactly $25 of parallel reservations fit");
  assert.equal(capCount, 5, "the rest fail daily_cap before settlement");
  assert.equal(await store.spentTodayUsd(), 25);
  // A cap-rejected proof was never reserved: it stays usable tomorrow /
  // after release. (Proofs of rejected attempts are not burned.)
  const rejectedIdx = results.findIndex((r) => r.status === "rejected");
  assert.equal(
    await store.claimProof(`proof-cap-${rejectedIdx}`),
    true,
    "cap rejection does not burn the proof"
  );
});

/* ---------------- executed split (sweep_settlement) ------------------- */

const sweepRefInput = {
  settlementTxHash: "ABC123DEF456",
  linkId: "1001",
  asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  amountAtomic: "1000000",
  routerContractId: "CBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5VK7L",
};

await ok("settlement ref: deterministic, 32 bytes, sensitive to every input", () => {
  const ref = deriveSettlementRef(sweepRefInput);
  assert.match(ref, /^[0-9a-f]{64}$/);
  assert.equal(deriveSettlementRef(sweepRefInput), ref);
  // Tx hash case does not change the ref (same settlement, same ref).
  assert.equal(
    deriveSettlementRef({ ...sweepRefInput, settlementTxHash: "abc123def456" }),
    ref
  );
  for (const change of [
    { settlementTxHash: "ABC123DEF457" },
    { linkId: "1002" },
    { amountAtomic: "1000001" },
    { asset: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC" },
    { routerContractId: "CDH2IWVLON6OZAW65LNVR7LJDHBDAJMNUIJU6WATPAFDTCOPGZDAX5LS" },
  ]) {
    assert.notEqual(deriveSettlementRef({ ...sweepRefInput, ...change }), ref);
  }
  assert.equal(settlementRefBytes(ref).length, 32);
  assert.throws(() => settlementRefBytes("abcd"));
  assert.throws(() => settlementRefBytes("z".repeat(64)));
});

await ok("sweep decision gates: mock/mainnet/no-link/no-tx/unconfigured", () => {
  const base = {
    mode: "facilitator" as const,
    linkId: "1001",
    settlementTxHash: "abc123",
  };
  assert.deepEqual(decideSweepAttempt({ ...base, mode: "mock", env: {} }), {
    attempt: false,
    reason: "mock_mode",
    detail: "Mock mode: no funds moved, no on-chain split executed.",
  });
  const mainnet = decideSweepAttempt({
    ...base,
    env: { NEXT_PUBLIC_STELLAR_NETWORK: "mainnet", NGPAY_SETTLER_SECRET: "SXXX" },
  });
  assert.equal(mainnet.attempt, false);
  if (!mainnet.attempt) assert.equal(mainnet.reason, "mainnet_refused");
  const noLink = decideSweepAttempt({
    ...base,
    linkId: null,
    env: { NGPAY_SETTLER_SECRET: "SXXX" },
  });
  assert.equal(noLink.attempt, false);
  if (!noLink.attempt) assert.equal(noLink.reason, "no_link");
  const noTx = decideSweepAttempt({
    ...base,
    settlementTxHash: null,
    env: { NGPAY_SETTLER_SECRET: "SXXX" },
  });
  assert.equal(noTx.attempt, false);
  if (!noTx.attempt) assert.equal(noTx.reason, "missing_settlement_tx");
  const unconfigured = decideSweepAttempt({ ...base, env: {} });
  assert.equal(unconfigured.attempt, false);
  if (!unconfigured.attempt) assert.equal(unconfigured.reason, "settler_not_configured");
  assert.deepEqual(
    decideSweepAttempt({ ...base, env: { NGPAY_SETTLER_SECRET: "SXXX" } }),
    { attempt: true }
  );
});

await ok("expected sweep breakdown: remainder to wallet, exact conservation", () => {
  for (const total of [1n, 3n, 999_999n, 333_333_333n]) {
    const b = expectedSweepBreakdown("1001", total, {
      wallet: 6000,
      savings: 2500,
      spend: 1500,
    });
    assert.equal(
      BigInt(b.toWalletAtomic) + BigInt(b.toYieldAtomic) + BigInt(b.toSpendAtomic),
      total
    );
    assert.equal(BigInt(b.toYieldAtomic), (total * 2500n) / 10_000n);
    assert.equal(BigInt(b.toSpendAtomic), (total * 1500n) / 10_000n);
  }
  assert.throws(() =>
    expectedSweepBreakdown("1001", 100n, { wallet: 1, savings: 1, spend: 1 })
  );
});

await ok("parse sweep return value: snake_case, conservation checked", () => {
  const good = parseSweepReturnValue({
    link_id: 1001n,
    total_amount: 1_000_000n,
    to_wallet: 600_000n,
    to_yield: 250_000n,
    to_spend: 150_000n,
  });
  assert.deepEqual(good, {
    linkId: "1001",
    totalAtomic: "1000000",
    toWalletAtomic: "600000",
    toYieldAtomic: "250000",
    toSpendAtomic: "150000",
  });
  assert.equal(parseSweepReturnValue(null), null);
  assert.equal(parseSweepReturnValue({ link_id: 1001n }), null);
  // Non-conserving breakdown is never reported.
  assert.equal(
    parseSweepReturnValue({
      link_id: 1001n,
      total_amount: 100n,
      to_wallet: 60n,
      to_yield: 25n,
      to_spend: 14n,
    }),
    null
  );
});

await ok("already-swept error classification (contract error #10)", () => {
  assert.ok(isAlreadySweptError("HostError: Error(Contract, #10)"));
  assert.ok(isAlreadySweptError("SettlementAlreadySwept"));
  assert.ok(!isAlreadySweptError("Error(Contract, #100)"));
  assert.ok(!isAlreadySweptError("Error(Contract, #9)"));
  assert.ok(!isAlreadySweptError("network timeout"));
});

await ok("executeSplit: mock and unconfigured never claim executed, invoker untouched", async () => {
  let calls = 0;
  const invoke = async () => {
    calls++;
    return { hash: "should-not-happen", returnValue: {} };
  };
  const mock = await executeSplitAfterSettlement({
    mode: "mock",
    linkId: "1001",
    asset: sweepRefInput.asset,
    amountAtomic: "1000000",
    settlementTxHash: null,
    env: { NGPAY_SETTLER_SECRET: "SXXX" },
    invoke,
  });
  assert.equal(mock.executed, false);
  if (!mock.executed) assert.equal(mock.reason, "mock_mode");
  const unconfigured = await executeSplitAfterSettlement({
    mode: "facilitator",
    linkId: "1001",
    asset: sweepRefInput.asset,
    amountAtomic: "1000000",
    settlementTxHash: "abc123",
    env: {},
    invoke,
  });
  assert.equal(unconfigured.executed, false);
  if (!unconfigured.executed) assert.equal(unconfigured.reason, "settler_not_configured");
  assert.equal(calls, 0);
});

await ok("executeSplit: confirmed sweep executes once; replay is already_swept", async () => {
  // Fake on-chain idempotency ledger keyed by settlement_ref.
  const sweptRefs = new Set<string>();
  const seenArgs: SweepInvokeArgs[] = [];
  const invoke = async (args: SweepInvokeArgs) => {
    seenArgs.push(args);
    if (sweptRefs.has(args.settlementRef)) {
      throw new Error("simulation failed: Error(Contract, #10)");
    }
    sweptRefs.add(args.settlementRef);
    return {
      hash: "sweephash123",
      returnValue: {
        link_id: 1001n,
        total_amount: 1_000_000n,
        to_wallet: 600_000n,
        to_yield: 250_000n,
        to_spend: 150_000n,
      },
    };
  };
  const params = {
    mode: "facilitator" as const,
    linkId: "1001",
    asset: sweepRefInput.asset,
    amountAtomic: "1000000",
    settlementTxHash: "ABC123DEF456",
    splitBps: { wallet: 6000, savings: 2500, spend: 1500 },
    routerContractId: sweepRefInput.routerContractId,
    env: { NGPAY_SETTLER_SECRET: "SFAKE-SETTLER-SECRET-NOT-REAL" },
    invoke,
  };
  const first = await executeSplitAfterSettlement(params);
  assert.equal(first.executed, true);
  if (first.executed) {
    assert.equal(first.sweepTxHash, "sweephash123");
    assert.equal(first.breakdown.toWalletAtomic, "600000");
    assert.equal(first.settlementRef, deriveSettlementRef(sweepRefInput));
  }
  // Same settlement again -> same ref -> contract replay rejection, and the
  // result must not claim a second execution.
  const second = await executeSplitAfterSettlement(params);
  assert.equal(second.executed, false);
  if (!second.executed) assert.equal(second.reason, "already_swept");
  assert.equal(seenArgs.length, 2);
  assert.equal(seenArgs[0].settlementRef, seenArgs[1].settlementRef);
  // Secret is passed to the signer only, never present in results.
  assert.ok(!JSON.stringify(first).includes("SFAKE"));
  assert.ok(!JSON.stringify(second).includes("SFAKE"));
});

await ok("executeSplit: unconfirmed or failed sweep stays allocation-only", async () => {
  const base = {
    mode: "facilitator" as const,
    linkId: "1001",
    asset: sweepRefInput.asset,
    amountAtomic: "1000000",
    settlementTxHash: "abc123",
    splitBps: { wallet: 6000, savings: 2500, spend: 1500 },
    env: { NGPAY_SETTLER_SECRET: "SFAKE" },
  };
  const unconfirmed = await executeSplitAfterSettlement({
    ...base,
    invoke: async () => ({ hash: "pendinghash", returnValue: null }),
  });
  assert.equal(unconfirmed.executed, false);
  if (!unconfirmed.executed) {
    assert.equal(unconfirmed.reason, "sweep_unconfirmed");
    assert.equal(unconfirmed.sweepTxHash, "pendinghash");
  }
  const failed = await executeSplitAfterSettlement({
    ...base,
    invoke: async () => {
      throw new Error("RPC unavailable");
    },
  });
  assert.equal(failed.executed, false);
  if (!failed.executed) assert.equal(failed.reason, "sweep_failed");
});

console.log(`\n${passed} agent-payment tests passed`);
