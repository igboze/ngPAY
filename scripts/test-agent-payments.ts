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
} from "../src/lib/agent-payments";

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

console.log(`\n${passed} agent-payment tests passed`);
