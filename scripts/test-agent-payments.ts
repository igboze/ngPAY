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
  recordSpendUsdAsync,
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
  const day1 = new Date("2026-12-30T10:00:00Z");
  const day2 = new Date("2026-12-31T10:00:00Z");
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

console.log(`\n${passed} agent-payment tests passed`);
