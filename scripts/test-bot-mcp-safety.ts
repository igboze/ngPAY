/**
 * Regression tests for slice-A safety fixes (no network, no real secrets):
 *  H1 simulator identity cannot impersonate a Telegram user
 *  H2 bot/MCP never pay a USDC link in XLM (asset pre-flight + parsing)
 *  M3 confirm_* requires real, bound, single-use pending state
 *  Lows: no silent amount clamping; MCP errors are sanitized
 * Run: npm run test:bot
 */
import assert from "node:assert";
import { createHmac } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";

process.env.TELEGRAM_WALLET_MASTER_SECRET = "test-only-secret-for-unit-tests";

const {
  deriveTelegramUserKeypair,
  issueSimulatorSession,
  resolveSimulatorSession,
  verifySimulatorToken,
} = await import("../src/lib/telegram-wallet");
const {
  assertDemoPayerCanPayLink,
  classifyLinkAsset,
  LinkPaymentError,
} = await import("../src/lib/orbit-service");
const { STELLAR_CONFIG } = await import("../src/lib/stellar-config");
const {
  consumePendingConfirmation,
  createPendingConfirmation,
  handleTelegramInput,
  parseFlexibleAmountToXlm,
} = await import("../src/lib/telegram-bot");
const { callMcpTool, requireAmountInRange, sanitizeMcpError } =
  await import("../src/lib/mcp-tools");

let passed = 0;
async function ok(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

/* ---------------- H1: simulator identity ---------------- */

await ok("H1: client-supplied numeric sessionId is never the identity", () => {
  const victimId = "123456789";
  const session = resolveSimulatorSession({ sessionId: victimId });
  assert.notEqual(session.userId, victimId);
  assert.ok(session.userId.startsWith("sim:"));
  assert.notEqual(
    deriveTelegramUserKeypair(session.userId).publicKey(),
    deriveTelegramUserKeypair(victimId).publicKey(),
    "simulator session must not reach the victim's wallet"
  );
});

await ok("H1: issued token round-trips and is stable for the client", () => {
  const issued = issueSimulatorSession();
  assert.equal(verifySimulatorToken(issued.simToken), issued.userId);
  const again = resolveSimulatorSession({ simToken: issued.simToken });
  assert.equal(again.userId, issued.userId);
  assert.equal(again.issued, false);
});

await ok("H1: forged/tampered/expired tokens are rejected, fresh session issued", () => {
  const issued = issueSimulatorSession();
  const [v, rand, exp, sig] = issued.simToken.split(".");
  assert.equal(verifySimulatorToken(`${v}.${rand}.${exp}.${sig}x`), null);
  assert.equal(
    verifySimulatorToken(`${v}.${"A".repeat(43)}.${exp}.${sig}`),
    null
  );
  assert.equal(verifySimulatorToken("123456789"), null);
  assert.equal(verifySimulatorToken(undefined), null);
  const past = Date.now() - 31 * 24 * 3600 * 1000;
  const expired = issueSimulatorSession(past);
  assert.equal(verifySimulatorToken(expired.simToken), null);
  const resolved = resolveSimulatorSession({ simToken: expired.simToken });
  assert.equal(resolved.issued, true);
  assert.notEqual(resolved.userId, expired.userId);
});

await ok("H1: simulator wallet domain is separate; real Telegram wallets unchanged", () => {
  // Real-user derivation must stay byte-identical to the legacy formula
  // so existing Telegram demo wallets do not move.
  const legacySeed = createHmac(
    "sha256",
    process.env.TELEGRAM_WALLET_MASTER_SECRET!
  )
    .update("ngPAY-ORBIT-TG-TESTNET-WALLET-v1:123456789")
    .digest();
  assert.equal(
    deriveTelegramUserKeypair("123456789").publicKey(),
    Keypair.fromRawEd25519Seed(legacySeed).publicKey()
  );
  // Same raw suffix, different domain => different wallet.
  assert.notEqual(
    deriveTelegramUserKeypair("sim:abc").publicKey(),
    deriveTelegramUserKeypair("abc").publicKey()
  );
});

/* ---------------- H2: asset-aware payments ---------------- */

await ok("H2: link asset classification branches on the real asset", () => {
  assert.equal(classifyLinkAsset(STELLAR_CONFIG.assets.xlmSac), "XLM");
  assert.equal(classifyLinkAsset(STELLAR_CONFIG.assets.usdcSac), "USDC");
  assert.equal(classifyLinkAsset("CUNKNOWN"), null);
  assert.equal(classifyLinkAsset(undefined), null);
});

await ok("H2: demo payer refuses USDC/unknown/paused links before paying", () => {
  const usdcLink = { active: true, asset: STELLAR_CONFIG.assets.usdcSac };
  assert.throws(
    () => assertDemoPayerCanPayLink(usdcLink, "1002"),
    (e: unknown) =>
      e instanceof LinkPaymentError &&
      e.code === "link_asset_usdc_unsupported" &&
      /takes dollars \(USDC\), not XLM/.test(e.message)
  );
  assert.throws(
    () => assertDemoPayerCanPayLink({ active: true, asset: "CUNKNOWN" }, "9"),
    (e: unknown) =>
      e instanceof LinkPaymentError && e.code === "link_asset_unsupported"
  );
  assert.throws(
    () =>
      assertDemoPayerCanPayLink(
        { active: false, asset: STELLAR_CONFIG.assets.xlmSac },
        "1001"
      ),
    (e: unknown) => e instanceof LinkPaymentError && e.code === "link_inactive"
  );
  assert.equal(
    assertDemoPayerCanPayLink(
      { active: true, asset: STELLAR_CONFIG.assets.xlmSac },
      "1001"
    ),
    "XLM"
  );
});

await ok("H2: amount parsing carries the USDC value a USDC link would execute", () => {
  const rates = { ngnPerUsd: 1500, xlmUsd: 0.1 };
  const five = parseFlexibleAmountToXlm("$5", rates, "USD");
  assert.deepEqual(
    five.kind === "ok" && { xlm: five.xlm, usd: five.usd },
    { xlm: 50, usd: 5 }
  );
  const ngn = parseFlexibleAmountToXlm("7500NGN", rates, "USD");
  assert.equal(ngn.kind === "ok" && ngn.usd, 5);
  const bare = parseFlexibleAmountToXlm("5", rates, "USD");
  assert.equal(bare.kind, "bare");
});

/* ---------------- M3: pending confirmations ---------------- */

await ok("M3: pending confirmation is bound, single-use, and expiring", async () => {
  const nonce = await createPendingConfirmation({
    userId: "111",
    action: "confirm_offramp",
    params: { usdAmt: 25, bankCode: "000013", acctNum: "0123456789" },
  });
  // Wrong account (crafted callback) is refused and burns the record.
  const mismatch = await consumePendingConfirmation({
    nonce,
    userId: "111",
    action: "confirm_offramp",
    params: { usdAmt: 25, bankCode: "000013", acctNum: "9999999999" },
  });
  assert.deepEqual(mismatch, { ok: false, reason: "mismatch" });
  const afterBurn = await consumePendingConfirmation({
    nonce,
    userId: "111",
    action: "confirm_offramp",
    params: { usdAmt: 25, bankCode: "000013", acctNum: "0123456789" },
  });
  assert.equal(afterBurn.ok, false);

  const nonce2 = await createPendingConfirmation({
    userId: "111",
    action: "confirm_pay",
    params: { linkId: "1002", amount: 5, asset: "USDC" },
  });
  // Another user cannot spend it.
  const otherUser = await consumePendingConfirmation({
    nonce: nonce2,
    userId: "222",
    action: "confirm_pay",
    params: { linkId: "1002", amount: 5, asset: "USDC" },
  });
  assert.equal(otherUser.ok, false);

  const nonce3 = await createPendingConfirmation({
    userId: "111",
    action: "confirm_pay",
    params: { linkId: "1002", amount: 5, asset: "USDC" },
  });
  const good = await consumePendingConfirmation({
    nonce: nonce3,
    userId: "111",
    action: "confirm_pay",
    params: { linkId: "1002", amount: 5, asset: "USDC" },
  });
  assert.equal(good.ok, true);
  const replay = await consumePendingConfirmation({
    nonce: nonce3,
    userId: "111",
    action: "confirm_pay",
    params: { linkId: "1002", amount: 5, asset: "USDC" },
  });
  assert.equal(replay.ok, false);

  const nonce4 = await createPendingConfirmation({
    userId: "111",
    action: "confirm_onramp",
    params: { ngnAmt: 20000 },
    nowMs: Date.now() - 10 * 60 * 1000,
  });
  const expired = await consumePendingConfirmation({
    nonce: nonce4,
    userId: "111",
    action: "confirm_onramp",
    params: { ngnAmt: 20000 },
  });
  assert.deepEqual(expired, { ok: false, reason: "expired" });
});

await ok("M3: confirm_* without a review executes nothing", async () => {
  for (const input of [
    "confirm_pay 1001 5 XLM forgednonce",
    "confirm_pay 1002 5 USDC",
    "confirm_split 20 60 25 15 forgednonce",
    "confirm_onramp 20000 forgednonce",
    "confirm_offramp 25 000013 0123456789 forgednonce",
  ]) {
    const reply = await handleTelegramInput({ input, userId: "424242" });
    assert.match(reply.text, /nothing was sent|No .* was opened/i, input);
    assert.doesNotMatch(reply.text, /Paid|Preview|Ready/i, input);
  }
});

/* ---------------- Lows: clamping + MCP error sanitizing ---------------- */

await ok("Low: MCP amounts are refused, never silently clamped", async () => {
  assert.equal(requireAmountInRange(5, "amountXlm", 1, 500, "XLM"), 5);
  for (const bad of [0, 0.5, 501, 99999, NaN, "lots"]) {
    assert.throws(
      () => requireAmountInRange(bad, "amountXlm", 1, 500, "XLM"),
      /not adjusted and nothing was sent/
    );
  }
  // Through the tool surface: refused before any network call.
  const res = await callMcpTool("pay_link", {
    linkId: "1001",
    amountXlm: 99999,
    humanConfirmed: true,
  });
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /amount_out_of_range/);
  const res2 = await callMcpTool("create_payment_link", {
    title: "x",
    depositXlm: 0,
  });
  assert.equal(res2.isError, true);
  assert.match(res2.content[0].text, /amount_out_of_range/);
});

await ok("Low: MCP raw HostError/contract dumps never leak", () => {
  const host = new Error(
    "HostError: Error(Contract, #7) AssetMismatch at deposit_muxed wasm stack..."
  );
  const sanitized = sanitizeMcpError(host);
  assert.equal(sanitized.code, "internal_error");
  assert.doesNotMatch(sanitized.error, /HostError|Contract|wasm/i);
  const plain = new LinkPaymentError(
    "link_asset_usdc_unsupported",
    "Payment link #1002 takes dollars (USDC), not XLM. Nothing was sent."
  );
  assert.deepEqual(sanitizeMcpError(plain), {
    error: plain.message,
    code: "link_asset_usdc_unsupported",
  });
});

console.log(`\n${passed} tests passed`);
