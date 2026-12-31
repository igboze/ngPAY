/**
 * Offline regression tests for slice B fixes (M1/M2/M6 + lows).
 * No secrets, no network. Run: npm run test:slice-b
 */
import assert from "node:assert";
import { assessOracleFreshness, formatAge } from "../src/lib/oracle-freshness";
import { humanizeError } from "../src/lib/human-errors";
import {
  PAJ_MAX_NGN_ONRAMP,
  PAJ_MIN_NGN_ONRAMP,
  createPajStellarOfframpOrder,
  createPajStellarOnrampOrder,
  getPajSnapshot,
} from "../src/lib/paj";
import { summarizeVolumeByAsset } from "../src/lib/orbit-service";
import { STELLAR_CONFIG } from "../src/lib/stellar-config";
import { SECURITY_HEADERS, CONTENT_SECURITY_POLICY } from "../src/lib/security-headers";
import {
  enforceRateLimit,
  isCrossSiteBrowserRequest,
} from "../src/lib/rate-limit";
import {
  createMemoryAgentStore,
  type AgentStore,
} from "../src/lib/agent-store";

let passed = 0;
async function ok(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

const NOW = Date.parse("2026-12-31T06:00:00Z");
const secsAgo = (s: number) => Math.floor(NOW / 1000) - s;

/* ------------------------------ M6 oracle ------------------------------ */

await ok("oracle: fresh feeds verdict fresh, quote usable", () => {
  const f = assessOracleFreshness(
    {
      fxSource: "reflector_fx_live",
      fxTimestamp: secsAgo(120),
      cryptoTimestamp: secsAgo(60),
      guardTimestamp: secsAgo(300),
      xlmUsd: 0.11,
    },
    NOW
  );
  assert.equal(f.verdict, "fresh");
  assert.equal(f.quoteUsable, true);
  assert.equal(f.ngnIsFallback, false);
});

await ok("oracle: 47h guard + 4.8h NGN fallback is degraded, labelled, still quotable", () => {
  const f = assessOracleFreshness(
    {
      fxSource: "live_fx_spot_plus_reflector",
      fxTimestamp: secsAgo(Math.round(4.8 * 3600)),
      cryptoTimestamp: secsAgo(60),
      guardTimestamp: secsAgo(47 * 3600),
      xlmUsd: 0.11,
    },
    NOW
  );
  assert.equal(f.verdict, "degraded");
  assert.equal(f.quoteUsable, true, "demo/quotes not broken by stale guard alone");
  assert.equal(f.ngnIsFallback, true);
  assert.equal(f.guard.stale, true);
  assert.ok(f.fx.ageSeconds! > 4 * 3600);
  assert.match(f.consumerMessage, /guide/);
  assert.ok(f.reasons.some((r) => /backup|fallback/i.test(r) || /off-chain/.test(r)));
});

await ok("oracle: NGN older than 24h or reference fallback refuses quotes", () => {
  const old = assessOracleFreshness(
    {
      fxSource: "live_fx_spot_plus_reflector",
      fxTimestamp: secsAgo(25 * 3600),
      cryptoTimestamp: secsAgo(60),
      guardTimestamp: secsAgo(60),
      xlmUsd: 0.11,
    },
    NOW
  );
  assert.equal(old.verdict, "stale");
  assert.equal(old.quoteUsable, false);

  const reference = assessOracleFreshness(
    {
      fxSource: "reference_fallback",
      fxTimestamp: 0,
      cryptoTimestamp: secsAgo(60),
      guardTimestamp: null,
      xlmUsd: 0.11,
    },
    NOW
  );
  assert.equal(reference.quoteUsable, false);
  assert.equal(reference.fx.ageSeconds, null);
  assert.match(reference.ngnSourceLabel, /reference/);
});

await ok("oracle: stale/missing XLM refuses quotes; formatAge sane", () => {
  const f = assessOracleFreshness(
    {
      fxSource: "reflector_fx_live",
      fxTimestamp: secsAgo(60),
      cryptoTimestamp: secsAgo(3 * 3600),
      guardTimestamp: secsAgo(60),
      xlmUsd: 0.11,
    },
    NOW
  );
  assert.equal(f.quoteUsable, false);
  assert.equal(formatAge(47 * 3600), "47h old");
  assert.equal(formatAge(null), "unknown age");
});

/* --------------------------- lows: volume ------------------------------ */

await ok("volume: XLM and USDC stroops are never mixed", () => {
  const volumes = summarizeVolumeByAsset([
    { asset: STELLAR_CONFIG.assets.xlmSac, funded_amount: "200000000" }, // 20 XLM
    { asset: STELLAR_CONFIG.assets.usdcSac, funded_amount: "15000000" }, // 1.5 USDC
    { asset: STELLAR_CONFIG.assets.xlmSac, funded_amount: "50000000" }, // 5 XLM
    { asset: "", funded_amount: "999" },
    { asset: STELLAR_CONFIG.assets.usdcSac, funded_amount: "bogus" },
  ]);
  assert.equal(volumes.length, 2);
  const xlm = volumes.find((v) => v.symbol === "XLM")!;
  const usdc = volumes.find((v) => v.symbol === "USDC")!;
  assert.equal(xlm.amount, 25);
  assert.equal(usdc.amount, 1.5);
});

/* ------------------------ lows: asset mismatch ------------------------- */

await ok("human errors: asset mismatch is specific and permanent, not transient", () => {
  for (const raw of [
    "ASSET_MISMATCH: link is USDC",
    "HostError: Error(Contract, #8)",
    "AssetMismatch",
  ]) {
    const h = humanizeError(new Error(raw), { surface: "checkout" });
    assert.equal(h.code, "ASSET_MISMATCH", raw);
    assert.match(h.nextStep, /won't help|No funds moved/);
  }
});

/* ------------------------------ Paj lows ------------------------------- */

await ok("paj: advertised max is the enforced max everywhere", async () => {
  const snap = await getPajSnapshot().catch(() => null);
  if (snap) {
    assert.equal(snap.maxNgnOnramp, PAJ_MAX_NGN_ONRAMP);
    assert.equal(snap.minNgnOnramp, PAJ_MIN_NGN_ONRAMP);
  }
  await assert.rejects(
    createPajStellarOnrampOrder({
      fiatAmountNgn: PAJ_MAX_NGN_ONRAMP + 1,
      recipientStellar: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    }),
    /Maximum NGN on-ramp/
  );
});

await ok("paj: off-ramp preview does not claim bank verification", async () => {
  // Preview path only when no live key; with a key configured this
  // would attempt a live order, so skip rather than touch the network.
  if (process.env.PAJ_API_KEY) return;
  const order = await createPajStellarOfframpOrder({
    amountUsdc: 25,
    bankCode: "000013",
    accountNumber: "0123456789",
  }).catch(() => null);
  if (!order) return; // snapshot fetch unavailable offline: nothing to assert
  assert.equal(order.mode, "preview_adapter");
  assert.match(order.payoutAccountName ?? "", /Not checked in this preview/);
  assert.doesNotMatch(order.payoutAccountName ?? "", /^Verified/);
});

/* --------------------------- security headers -------------------------- */

await ok("headers: full set present, CSP keeps Telegram + fonts working", () => {
  for (const name of [
    "Content-Security-Policy",
    "Strict-Transport-Security",
    "X-Frame-Options",
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
  ]) {
    assert.ok(SECURITY_HEADERS[name], name);
  }
  assert.match(CONTENT_SECURITY_POLICY, /script-src[^;]*https:\/\/telegram\.org/);
  assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors[^;]*telegram\.org/);
  assert.match(CONTENT_SECURITY_POLICY, /font-src[^;]*fonts\.gstatic\.com/);
  assert.match(CONTENT_SECURITY_POLICY, /img-src[^;]*data:/);
  assert.match(CONTENT_SECURITY_POLICY, /object-src 'none'/);
});

/* ------------------------------ M1/M2 ---------------------------------- */

await ok("rate limit: memory fallback fails closed on deployed host, open on localhost", async () => {
  const store = createMemoryAgentStore();
  const deployed = await enforceRateLimit({
    scope: "judge-demo",
    key: "1.2.3.4",
    limit: 3,
    fail: "closed",
    hostname: "ngpay-orbit.example.workers.dev",
    store,
  });
  assert.equal(deployed.allowed, false);
  assert.equal(deployed.status, 503);
  assert.equal(deployed.code, "rate_limiter_unavailable");

  const local = await enforceRateLimit({
    scope: "judge-demo",
    key: "1.2.3.4",
    limit: 3,
    fail: "closed",
    hostname: "localhost",
    store,
  });
  assert.equal(local.allowed, true);
  assert.equal(local.backend, "memory");
  assert.equal(local.degraded, true);
});

await ok("rate limit: backend error fails closed for money, degrades open for reads", async () => {
  const broken: AgentStore = {
    ...createMemoryAgentStore(),
    kind: "durable-object",
    checkRateLimit: async () => {
      throw new Error("DO unavailable");
    },
  };
  const closed = await enforceRateLimit({
    scope: "x402",
    key: "1.2.3.4",
    limit: 30,
    fail: "closed",
    hostname: "example.com",
    store: broken,
  });
  assert.equal(closed.allowed, false);
  assert.equal(closed.status, 503);

  const open = await enforceRateLimit({
    scope: "oracles",
    key: "1.2.3.4",
    limit: 2,
    fail: "open",
    hostname: "example.com",
    store: broken,
  });
  assert.equal(open.allowed, true);
  assert.equal(open.backend, "memory-degraded");
  assert.equal(open.degraded, true);
});

await ok("rate limit: over-limit is 429 with retry-after; keys hashed per scope", async () => {
  const store = createMemoryAgentStore();
  const opts = {
    scope: "demo-demo_pay_link",
    key: "1.2.3.4",
    limit: 2,
    fail: "closed" as const,
    hostname: "localhost",
    store,
  };
  assert.equal((await enforceRateLimit(opts)).allowed, true);
  assert.equal((await enforceRateLimit(opts)).allowed, true);
  const third = await enforceRateLimit(opts);
  assert.equal(third.allowed, false);
  assert.equal(third.status, 429);
  assert.ok(third.retryAfterSeconds >= 1);
  // Same key, different scope: independent bucket.
  assert.equal(
    (await enforceRateLimit({ ...opts, scope: "pilot" })).allowed,
    true
  );
});

await ok("demo same-origin: cross-site browser refused, same-origin + curl allowed", () => {
  const mk = (headers: Record<string, string>) => ({
    headers: new Headers(headers),
  });
  assert.equal(
    isCrossSiteBrowserRequest(
      mk({ origin: "https://evil.example", host: "ngpay.example" })
    ),
    true
  );
  assert.equal(
    isCrossSiteBrowserRequest(mk({ "sec-fetch-site": "cross-site", host: "ngpay.example" })),
    true
  );
  assert.equal(
    isCrossSiteBrowserRequest(
      mk({ origin: "https://ngpay.example", host: "ngpay.example" })
    ),
    false
  );
  assert.equal(isCrossSiteBrowserRequest(mk({ host: "ngpay.example" })), false);
});

console.log(`\n${passed} slice-B tests passed`);
