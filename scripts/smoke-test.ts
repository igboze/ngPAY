import assert from "node:assert/strict";
import {
  decodeMuxedContractAddress,
  encodeMuxedContractAddress,
  isValidMuxedContractAddress,
} from "../src/lib/muxed";
import { getRpcServer, readReflectorPrice } from "../src/lib/soroban-client";
import { discoverSep24Anchor } from "../src/lib/sep24";
import { getStellarCrossChainTokens } from "../src/lib/near-intents-stellar";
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
  console.log(`   OK (${wAddr.slice(0, 12)}... -> ${decoded.contractId.slice(0, 8)}... #${decoded.muxedId})`);

  console.log("2. Testing live Stellar Testnet Protocol 30 Soroban RPC...");
  const rpc = getRpcServer();
  const latest = await rpc.getLatestLedger();
  assert.ok(latest.sequence > 0);
  console.log(`   OK (Ledger #${latest.sequence}, Protocol v${latest.protocolVersion})`);

  console.log("3. Testing live Reflector SEP-40 Oracles on Stellar Testnet...");
  const [xlm, ngn] = await Promise.all([
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "XLM"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorFx, "NGN"),
  ]);
  console.log(
    `   OK (XLM: $${xlm?.price?.toFixed(4) ?? "n/a"}, NGN feed: ${ngn?.price ?? "fallback"})`
  );

  console.log("4. Testing live SEP-1 / SEP-24 Anchor discovery (testanchor.stellar.org)...");
  const anchor = await discoverSep24Anchor("testanchor.stellar.org");
  assert.equal(anchor.live, true);
  console.log(
    `   OK (SEP-24 server: ${anchor.transferServerSep24}, assets: ${Object.keys(anchor.depositAssets).join(", ")})`
  );

  console.log("5. Testing live NEAR Intents 1Click Stellar cross-chain routes...");
  const { stellarDestinations, origins } = await getStellarCrossChainTokens();
  assert.ok(origins.length > 0);
  console.log(
    `   OK (${origins.length} origin tokens -> ${stellarDestinations.map((s) => s.symbol).join(", ")} on Stellar)`
  );

  console.log("\nAll ngPAY Orbit (Stellar) smoke tests PASSED!");
}

run().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
