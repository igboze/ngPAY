import assert from "node:assert/strict";
import crypto from "node:crypto";
import { decryptSecret, encryptSecret, verifyHmacSha256Hex } from "../src/lib/crypto";
import { getVibedPricing } from "../src/lib/vibed";
import { getCuratedOriginTokens } from "../src/lib/near-intents";
import { getPajLiveRates } from "../src/lib/paj";

async function run() {
  console.log("1. Testing AES-256-GCM secret encryption...");
  const secret = "paj_session_test_token_123456";
  const enc = encryptSecret(secret);
  assert.notEqual(enc, secret);
  assert.equal(decryptSecret(enc), secret);
  console.log("   OK");

  console.log("2. Testing Vibed HMAC-SHA256 webhook verification...");
  const body = JSON.stringify({ id: "evt_1", type: "card.otp", data: { code: "482913" } });
  const whSecret = "whsec_test_secret";
  const validSig = crypto.createHmac("sha256", whSecret).update(body).digest("hex");
  assert.equal(verifyHmacSha256Hex(body, validSig, whSecret), true);
  assert.equal(verifyHmacSha256Hex(body, "00".repeat(32), whSecret), false);
  assert.equal(verifyHmacSha256Hex(body + " ", validSig, whSecret), false);
  console.log("   OK");

  console.log("3. Testing live Vibed GET /api/v1/pricing...");
  const pricing = await getVibedPricing();
  assert.equal(pricing.currency, "USD");
  assert.ok(pricing.card_issue_usd > 0);
  assert.ok(pricing.online_card.card_issue_usd > 0);
  console.log(
    `   OK (Standard: $${pricing.card_issue_usd}, Online: $${pricing.online_card.card_issue_usd})`
  );

  console.log("4. Testing live NEAR Intents 1Click /v0/tokens...");
  const { solanaUsdcAsset, origins } = await getCuratedOriginTokens();
  assert.ok(solanaUsdcAsset?.assetId, "Expected Solana USDC assetId");
  assert.ok(origins.length > 0, "Expected curated cross-chain origin tokens");
  console.log(
    `   OK (Solana USDC: ${solanaUsdcAsset.assetId}, Origins: ${origins.length} tokens across Tron/BSC/Base/Arb/ETH/etc.)`
  );

  console.log("5. Testing live PAJ Cash Production rates...");
  const pajRates = await getPajLiveRates();
  assert.ok(pajRates.onRampRate > 500);
  assert.ok(pajRates.offRampRate > 500);
  console.log(
    `   OK (${pajRates.source}: Buy ₦${pajRates.onRampRate}/$, Sell ₦${pajRates.offRampRate}/$)`
  );

  console.log("\nAll ngPAY smoke tests PASSED!");
}

run().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
