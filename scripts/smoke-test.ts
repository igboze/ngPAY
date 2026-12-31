import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  decodeMuxedContractAddress,
  encodeMuxedContractAddress,
  isValidMuxedContractAddress,
} from "../src/lib/muxed";
import {
  generatePqGuardianKeypair,
  signPqEmergencyFreeze,
  verifyPqEmergencyFreeze,
} from "../src/lib/pq";
import {
  createPajStellarOfframpOrder,
  createPajStellarOnrampOrder,
  getOracleSnapshot,
  getOrbitHealth,
  getPajSnapshot,
  startDemoSep24Session,
  verifyPajWebhookSignature,
} from "../src/lib/orbit-service";
import { discoverSep24Anchor } from "../src/lib/sep24";
import { getStellarCrossChainTokens } from "../src/lib/near-intents-stellar";
import { handleTelegramInput } from "../src/lib/telegram-bot";
import { STELLAR_CONFIG } from "../src/lib/stellar-config";

async function run() {
  console.log("1. Testing CAP-84 W... Muxed Contract StrKey encode/decode...");
  const sampleContract =
    STELLAR_CONFIG.contracts.router || STELLAR_CONFIG.assets.xlmSac;
  const wAddr = encodeMuxedContractAddress(sampleContract, 1001n);
  assert.ok(wAddr.startsWith("W"), `Expected W... address, got ${wAddr}`);
  assert.equal(isValidMuxedContractAddress(wAddr), true);
  const decoded = decodeMuxedContractAddress(wAddr);
  assert.equal(decoded.contractId, sampleContract);
  assert.equal(decoded.muxedId, "1001");
  console.log(
    `   OK (${wAddr.slice(0, 12)}... -> ${decoded.contractId.slice(0, 8)}... #${decoded.muxedId})`
  );

  console.log("2. Testing NIST FIPS 204 ML-DSA-65 (CAP-87) keygen + context sign/verify...");
  const pqKeys = generatePqGuardianKeypair();
  assert.equal(pqKeys.publicKeyBytes.length, 1952);
  assert.equal(pqKeys.secretKeyBytes.length, 4032);
  const pqSig = signPqEmergencyFreeze({
    secretKeyHex: pqKeys.secretKeyHex,
    contractId: STELLAR_CONFIG.contracts.policyVault,
    sponsor: "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ",
    beneficiary: "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT",
    reason: "smoke-test",
  });
  assert.equal(pqSig.signatureBytes.length, 3309);
  assert.equal(
    verifyPqEmergencyFreeze({
      publicKeyHex: pqKeys.publicKeyHex,
      messageHex: pqSig.messageHex,
      signatureHex: pqSig.signatureHex,
    }),
    true
  );
  console.log("   OK (1,952B pubkey, 3,309B sig, context ngPAY-PQ-FREEZE-v1 verified)");

  console.log("3. Testing live Stellar Testnet Protocol 30 Soroban RPC...");
  const health = await getOrbitHealth();
  assert.ok(health.latestLedger && health.latestLedger.sequence > 0);
  assert.equal(health.latestLedger.protocolVersion, 30);
  console.log(
    `   OK (Ledger #${health.latestLedger.sequence}, Protocol v${health.latestLedger.protocolVersion})`
  );

  console.log("4. Testing live Reflector SEP-40 + On-Chain ngpay_oracle_guard Dual-Oracle...");
  const oracles = await getOracleSnapshot(true);
  assert.ok(oracles.crypto.xlmUsd && oracles.crypto.xlmUsd > 0);
  assert.ok(oracles.fx.eurUsd && oracles.fx.eurUsd > 0);
  assert.ok(oracles.guardedOnChain.xlmGuard, "Expected live on-chain xlmGuard");
  assert.ok(oracles.guardedOnChain.eurGuard, "Expected live on-chain eurGuard");
  console.log(
    `   OK (XLM: $${oracles.crypto.xlmUsd.toFixed(4)} [spread ${oracles.guardedOnChain.xlmGuard.spread_bps} bps], EUR: $${oracles.fx.eurUsd.toFixed(4)} [spread ${oracles.guardedOnChain.eurGuard.spread_bps} bps], NGN: ₦${oracles.fx.ngnPerUsd})`
  );

  console.log("5. Testing live SEP-1 / SEP-10 / SEP-24 Interactive Session (testanchor.stellar.org)...");
  const anchor = await discoverSep24Anchor("testanchor.stellar.org");
  assert.equal(anchor.live, true);
  const sep24Session = await startDemoSep24Session({
    kind: "deposit",
    assetCode: "SRT",
  });
  assert.ok(sep24Session.interactiveUrl.startsWith("https://"));
  console.log(
    `   OK (SEP-10 JWT + SEP-24 interactive URL issued: ${sep24Session.transactionId})`
  );

  console.log("6. Testing live NEAR Intents 1Click Stellar cross-chain routes...");
  const { stellarDestinations, origins } = await getStellarCrossChainTokens();
  assert.ok(origins.length > 0);
  console.log(
    `   OK (${origins.length} origin tokens -> ${stellarDestinations.map((s) => s.symbol).join(", ")} on Stellar)`
  );

  console.log("7. Testing Telegram Bot task-first /start, wallet memory, fiat confirm & typo handling...");
  const [tgStart, tgWallet, tgPayPreview, tgTypo, tgOracles, tgLinks, tgVault] =
    await Promise.all([
      handleTelegramInput({ input: "/start", userId: "smoke-test-user-1" }),
      handleTelegramInput({ input: "/wallet", userId: "smoke-test-user-1" }),
      handleTelegramInput({ input: "/pay 1001 $2", userId: "smoke-test-user-1" }),
      handleTelegramInput({ input: "/payy", userId: "smoke-test-user-1" }),
      handleTelegramInput({ input: "/oracles", userId: "smoke-test-user-1" }),
      handleTelegramInput({ input: "/links", userId: "smoke-test-user-1" }),
      handleTelegramInput({ input: "/vault", userId: "smoke-test-user-1" }),
    ]);

  assert.ok(tgStart.text.includes("ngPAY Orbit") && (tgStart.buttons?.length ?? 0) >= 4);
  assert.ok(!tgStart.text.toLowerCase().includes("freeze"), "/start should not mention freeze");
  assert.ok(!tgStart.text.toLowerCase().includes("bps"), "/start should not expose raw BPS");
  assert.ok(/G[A-Z2-7]{55}/.test(tgWallet.text), "Expected /wallet to show user Stellar G... wallet");
  assert.ok(tgWallet.text.includes("$") && tgWallet.text.includes("₦"), "Expected fiat balance in /wallet");
  assert.ok(tgPayPreview.text.includes("Confirm Payment") && tgPayPreview.text.includes("Total:"), "/pay must ask confirmation with total before moving funds");
  assert.ok(tgTypo.text.includes("/pay"), "Unknown command /payy should suggest /pay");
  assert.ok(tgOracles.text.includes("FX Guard"));
  assert.ok(tgLinks.text.includes("Orbit Links"));
  assert.ok(tgVault.text.includes("Orbit Vault"));
  console.log("   OK (Task-first /start, persistent wallet memory, fiat /pay confirm, & typo suggestions verified)");

  console.log("8. Testing Paj Cash v2 NGN On/Off-Ramp (live rates, webhook HMAC & Telegram parity)...");
  const pajSnap = await getPajSnapshot();
  assert.ok(pajSnap.rates.onRampRate > 200 && pajSnap.rates.offRampRate > 200);
  assert.ok(pajSnap.banks.length >= 5);
  const sampleOn = await createPajStellarOnrampOrder({
    fiatAmountNgn: 20000,
    recipientStellar: "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ",
  });
  assert.equal(sampleOn.direction, "onramp");
  assert.ok(sampleOn.tokenAmount > 0);
  const sampleOff = await createPajStellarOfframpOrder({
    amountUsdc: 25,
    bankCode: "000013",
    accountNumber: "0123456789",
  });
  assert.equal(sampleOff.direction, "offramp");
  assert.ok(sampleOff.fiatAmount > 1000);
  const ts = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify({ id: "ord_123", status: "COMPLETED" });
  const testSecret = "whsec_test_secret_for_smoke_verification";
  const sig = `v1=${createHmac("sha256", testSecret).update(`${ts}.${rawBody}`).digest("hex")}`;
  assert.equal(
    verifyPajWebhookSignature({
      rawBody,
      timestampHeader: ts,
      signatureHeader: sig,
      secret: testSecret,
    }).ok,
    true
  );
  const tgNgn = await handleTelegramInput({ input: "/ngn", userId: "smoke-test-user-1" });
  assert.ok(tgNgn.text.includes("Paj Cash") && tgNgn.text.includes("₦"));
  console.log(
    `   OK (Paj NGN buy ₦${pajSnap.rates.onRampRate} / sell ₦${pajSnap.rates.offRampRate} [${pajSnap.rates.source}], HMAC verified, Telegram /ngn parity OK)`
  );

  console.log("\nAll 8 ngPAY Orbit (Web + Telegram + Paj Cash NGN + Stellar Protocol 30) smoke tests PASSED!");
}

run().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
