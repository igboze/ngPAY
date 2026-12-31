import assert from "node:assert/strict";
import {
  buildPqFreezeMessage,
  generatePqGuardianKeypair,
  parsePqFreezeMessage,
  signPqEmergencyFreeze,
  verifyPqEmergencyFreeze,
} from "../src/lib/pq";

/**
 * Bound single-use PQ freeze message (v2) — must match
 * `validate_freeze_message` in contracts/ngpay_policy_vault exactly.
 * Run: npm run test:pq
 */
const CONTRACT = "CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7";
const SPONSOR = "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ";
const BENEFICIARY = "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT";
const OTHER = "GAJFGWSRXR7AWFHL4RLK5SI2OR7PSD4SGGC5GRMFGLQNVLL3XXJCETC4";
const NOW = 1_767_000_000;

function expectThrow(fn: () => unknown, pattern: RegExp, label: string) {
  assert.throws(fn, pattern, label);
  console.log(`   ok: ${label}`);
}

// Exact canonical format
const msg = buildPqFreezeMessage({
  contractId: CONTRACT,
  sponsor: SPONSOR,
  beneficiary: BENEFICIARY,
  nonce: 1004,
  expiry: NOW + 600,
  reason: "emergency-lock",
});
assert.equal(
  msg,
  `FREEZE:v2:${CONTRACT}:${SPONSOR}:${BENEFICIARY}:1004:${NOW + 600}:emergency-lock`
);
console.log("   ok: canonical v2 format");

// Round-trip parse with matching binding
const parsed = parsePqFreezeMessage(msg, {
  contractId: CONTRACT,
  sponsor: SPONSOR,
  beneficiary: BENEFICIARY,
  nowSecs: NOW,
});
assert.deepEqual(parsed, {
  contractId: CONTRACT,
  sponsor: SPONSOR,
  beneficiary: BENEFICIARY,
  nonce: 1004,
  expiry: NOW + 600,
  reason: "emergency-lock",
});
console.log("   ok: parse round-trip");

// Binding mismatches are refused
for (const [label, expected] of [
  ["wrong beneficiary", { contractId: CONTRACT, sponsor: SPONSOR, beneficiary: OTHER }],
  ["wrong sponsor", { contractId: CONTRACT, sponsor: OTHER, beneficiary: BENEFICIARY }],
  [
    "wrong contract",
    {
      contractId: "CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP",
      sponsor: SPONSOR,
      beneficiary: BENEFICIARY,
    },
  ],
] as const) {
  expectThrow(
    () => parsePqFreezeMessage(msg, { ...expected, nowSecs: NOW }),
    /different vault, sponsor or beneficiary/,
    label
  );
}

// Legacy unbound format, expired, far-future, non-canonical numbers
expectThrow(
  () =>
    parsePqFreezeMessage(`FREEZE:${SPONSOR}:${BENEFICIARY}:emergency-lock`, {
      contractId: CONTRACT,
      sponsor: SPONSOR,
      beneficiary: BENEFICIARY,
      nowSecs: NOW,
    }),
  /not the bound v2 format/,
  "legacy unbound format refused"
);
expectThrow(
  () =>
    parsePqFreezeMessage(
      buildPqFreezeMessage({
        contractId: CONTRACT,
        sponsor: SPONSOR,
        beneficiary: BENEFICIARY,
        nonce: 1005,
        expiry: NOW - 1,
        reason: "emergency-lock",
      }),
      { contractId: CONTRACT, sponsor: SPONSOR, beneficiary: BENEFICIARY, nowSecs: NOW }
    ),
  /expired/,
  "expired refused"
);
expectThrow(
  () =>
    parsePqFreezeMessage(
      buildPqFreezeMessage({
        contractId: CONTRACT,
        sponsor: SPONSOR,
        beneficiary: BENEFICIARY,
        nonce: 1006,
        expiry: NOW + 86_401,
        reason: "emergency-lock",
      }),
      { contractId: CONTRACT, sponsor: SPONSOR, beneficiary: BENEFICIARY, nowSecs: NOW }
    ),
  /too far into the future/,
  "far-future expiry refused"
);
expectThrow(
  () =>
    parsePqFreezeMessage(
      `FREEZE:v2:${CONTRACT}:${SPONSOR}:${BENEFICIARY}:01007:${NOW + 600}:x`,
      { contractId: CONTRACT, sponsor: SPONSOR, beneficiary: BENEFICIARY, nowSecs: NOW }
    ),
  /invalid nonce or expiry/,
  "leading-zero nonce refused (contract parser parity)"
);

// Sign + verify, with and without expected binding; tampering fails
const keys = generatePqGuardianKeypair();
const signed = signPqEmergencyFreeze({
  secretKeyHex: keys.secretKeyHex,
  contractId: CONTRACT,
  sponsor: SPONSOR,
  beneficiary: BENEFICIARY,
  nonce: 1008,
  expiry: Math.floor(Date.now() / 1000) + 600,
  reason: "test",
});
assert.equal(signed.signatureBytes.length, 3309);
assert.equal(
  verifyPqEmergencyFreeze({
    publicKeyHex: keys.publicKeyHex,
    messageHex: signed.messageHex,
    signatureHex: signed.signatureHex,
    expected: { contractId: CONTRACT, sponsor: SPONSOR, beneficiary: BENEFICIARY },
  }),
  true
);
assert.equal(
  verifyPqEmergencyFreeze({
    publicKeyHex: keys.publicKeyHex,
    messageHex: signed.messageHex,
    signatureHex: signed.signatureHex,
    expected: { contractId: CONTRACT, sponsor: SPONSOR, beneficiary: OTHER },
  }),
  false,
  "valid signature for another beneficiary must not verify for this one"
);
const tampered = Buffer.from(signed.messageBytes);
tampered[tampered.length - 1] ^= 1;
assert.equal(
  verifyPqEmergencyFreeze({
    publicKeyHex: keys.publicKeyHex,
    messageHex: tampered.toString("hex"),
    signatureHex: signed.signatureHex,
  }),
  false
);
console.log("   ok: sign/verify, binding check, tamper rejection");

console.log("PQ freeze message tests passed.");
