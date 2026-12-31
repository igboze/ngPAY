/**
 * ML-DSA-65 guardian keys — custody invariant (docs/threat-model.md):
 *
 * For a USER's guardian, keygen and signing MUST happen client-side only
 * (src/app/vault/page.tsx dynamically imports this module in the browser).
 * The secret key never leaves the browser: only the public key (bound
 * on-chain via `vault_set_pq_guardian`) and freeze signatures/messages are
 * sent to any server. `/api/vault` therefore exposes no keygen/sign action
 * and rejects secret-bearing payloads.
 *
 * The one server-side use is the guided Testnet walkthrough
 * (`runVaultDemoLifecycle`), which generates its OWN ephemeral demo keys
 * for throwaway demo accounts — never a user's guardian secret.
 */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

/**
 * Exact FIPS 204 domain separation context enforced inside
 * `contracts/ngpay_policy_vault/src/lib.rs` (`pq_emergency_freeze`).
 */
export const PQ_FREEZE_CONTEXT = "ngPAY-PQ-FREEZE-v1";

/**
 * Canonical bound freeze message (v2), enforced byte-for-byte by the
 * contract (`validate_freeze_message` in the vault contract) and checked
 * again by `/api/tx` before it prepares a freeze transaction:
 *
 *   FREEZE:v2:{contractId}:{sponsor}:{beneficiary}:{nonce}:{expiry}:{reason}
 *
 * - contractId/sponsor/beneficiary bind the signature to one vault
 *   deployment and one allowance — it cannot be replayed against another
 *   beneficiary, sponsor or contract.
 * - nonce is single-use and monotonic per (sponsor, beneficiary): the
 *   contract stores the last consumed nonce and refuses anything at or
 *   below it, so a freeze signature is dead after one use even if the
 *   sponsor unfreezes immediately. Defaults to the current time in
 *   milliseconds; callers that know the on-chain nonce should pass
 *   `max(Date.now(), lastConsumedNonce + 1)`.
 * - expiry is a unix timestamp (seconds), at most
 *   PQ_FREEZE_MAX_TTL_SECS in the future, so a leaked signature goes
 *   stale quickly. Defaults to 10 minutes from signing.
 * - reason is free text (no control characters); it is covered by the
 *   signature but ignored by validation.
 *
 * Deployment note: the currently deployed vault contract does not parse
 * the message, so v2 messages already work against it and `/api/tx`
 * enforces the binding/expiry API-side today. On-chain nonce consumption
 * and binding enforcement arrive with the redeployed contract — see
 * docs/threat-model.md §4.
 */
export const PQ_FREEZE_MAX_TTL_SECS = 86_400;
export const PQ_FREEZE_DEFAULT_TTL_SECS = 600;

export interface PqGuardianKeypair {
  publicKeyHex: string;
  secretKeyHex: string;
  publicKeyBytes: Uint8Array;
  secretKeyBytes: Uint8Array;
}

export interface PqFreezeMessageFields {
  contractId: string;
  sponsor: string;
  beneficiary: string;
  nonce: number;
  expiry: number;
  reason: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, "");
  if (clean.length % 2 !== 0) {
    throw new Error("Invalid hex length");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function assertStellarAddress(value: string, label: string, prefixes: string) {
  if (
    typeof value !== "string" ||
    value.length !== 56 ||
    !prefixes.includes(value[0]) ||
    !/^[A-Z2-7]{56}$/.test(value)
  ) {
    throw new Error(
      `Invalid ${label} for PQ freeze message: expected a 56-character Stellar address starting with ${prefixes
        .split("")
        .join("/")}`
    );
  }
}

function assertCanonicalUint(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid ${label} for PQ freeze message: ${value}`);
  }
}

/** Build the exact canonical v2 freeze message the contract validates. */
export function buildPqFreezeMessage(fields: PqFreezeMessageFields): string {
  assertStellarAddress(fields.contractId, "vault contract id", "C");
  assertStellarAddress(fields.sponsor, "sponsor", "GC");
  assertStellarAddress(fields.beneficiary, "beneficiary", "GC");
  assertCanonicalUint(fields.nonce, "nonce");
  assertCanonicalUint(fields.expiry, "expiry");
  const reason = (fields.reason || "emergency-lock").trim() || "emergency-lock";
  if (/[\u0000-\u001f\u007f]/.test(reason)) {
    throw new Error("Invalid reason for PQ freeze message: control characters");
  }
  return `FREEZE:v2:${fields.contractId}:${fields.sponsor}:${fields.beneficiary}:${fields.nonce}:${fields.expiry}:${reason}`;
}

/**
 * Parse + validate a v2 freeze message against the expected binding.
 * Returns the fields, or throws with a plain reason. Used by `/api/tx`
 * so an unbound, expired or far-future freeze is refused before a
 * transaction is even prepared (the redeployed contract enforces the
 * same rules plus single-use nonce consumption on-chain).
 */
export function parsePqFreezeMessage(
  messageText: string,
  expected: {
    contractId: string;
    sponsor: string;
    beneficiary: string;
    nowSecs?: number;
  }
): PqFreezeMessageFields {
  const parts = messageText.split(":");
  if (parts.length < 7 || parts[0] !== "FREEZE" || parts[1] !== "v2") {
    throw new Error(
      "Freeze message is not the bound v2 format. Sign a fresh emergency freeze and try again."
    );
  }
  const [, , contractId, sponsor, beneficiary, nonceText, expiryText] = parts;
  const reason = parts.slice(7).join(":");
  if (
    contractId !== expected.contractId ||
    sponsor !== expected.sponsor ||
    beneficiary !== expected.beneficiary
  ) {
    throw new Error(
      "Freeze message is bound to a different vault, sponsor or beneficiary. Sign a fresh emergency freeze for this allowance."
    );
  }
  // Canonical decimal only — mirrors the contract parser exactly.
  const canonical = /^[1-9][0-9]*$/;
  if (!canonical.test(nonceText) || !canonical.test(expiryText)) {
    throw new Error("Freeze message has an invalid nonce or expiry.");
  }
  const nonce = Number(nonceText);
  const expiry = Number(expiryText);
  assertCanonicalUint(nonce, "nonce");
  assertCanonicalUint(expiry, "expiry");
  const nowSecs = expected.nowSecs ?? Math.floor(Date.now() / 1000);
  if (expiry < nowSecs) {
    throw new Error(
      "This emergency freeze signature has expired. Sign a fresh one and submit it promptly."
    );
  }
  if (expiry > nowSecs + PQ_FREEZE_MAX_TTL_SECS) {
    throw new Error(
      "This emergency freeze signature is valid too far into the future. Sign a fresh one."
    );
  }
  return { contractId, sponsor, beneficiary, nonce, expiry, reason };
}

/**
 * Generates a real NIST FIPS 204 ML-DSA-65 keypair:
 * - Public key: 1,952 bytes (`BytesN<1952>`)
 * - Secret key: 4,032 bytes
 */
export function generatePqGuardianKeypair(): PqGuardianKeypair {
  const { publicKey, secretKey } = ml_dsa65.keygen();
  return {
    publicKeyHex: bytesToHex(publicKey),
    secretKeyHex: bytesToHex(secretKey),
    publicKeyBytes: publicKey,
    secretKeyBytes: secretKey,
  };
}

/**
 * Signs a bound emergency freeze payload with FIPS 204 ML-DSA-65 using the
 * contract's exact domain context (`ngPAY-PQ-FREEZE-v1`).
 * Produces a 3,309-byte signature (`BytesN<3309>`) verifiable on-chain by
 * Stellar Protocol 30's native `env.crypto().ml_dsa_65_verify`.
 */
export function signPqEmergencyFreeze(params: {
  secretKeyHex: string;
  contractId: string;
  sponsor: string;
  beneficiary: string;
  reason?: string;
  /** Single-use monotonic nonce; defaults to Date.now() (milliseconds). */
  nonce?: number;
  /** Unix expiry in seconds; defaults to now + PQ_FREEZE_DEFAULT_TTL_SECS. */
  expiry?: number;
}): {
  messageText: string;
  messageBytes: Uint8Array;
  messageHex: string;
  signatureBytes: Uint8Array;
  signatureHex: string;
  context: string;
  nonce: number;
  expiry: number;
} {
  const sk = hexToBytes(params.secretKeyHex);
  if (sk.length !== 4032) {
    throw new Error(
      `Invalid ML-DSA-65 secret key length: expected 4032 bytes, got ${sk.length}`
    );
  }
  const nonce = params.nonce ?? Date.now();
  const expiry =
    params.expiry ?? Math.floor(Date.now() / 1000) + PQ_FREEZE_DEFAULT_TTL_SECS;
  const messageText = buildPqFreezeMessage({
    contractId: params.contractId,
    sponsor: params.sponsor,
    beneficiary: params.beneficiary,
    nonce,
    expiry,
    reason: params.reason?.trim() || "emergency-lock",
  });
  const messageBytes = new TextEncoder().encode(messageText);
  const ctxBytes = new TextEncoder().encode(PQ_FREEZE_CONTEXT);

  const signatureBytes = ml_dsa65.sign(messageBytes, sk, { context: ctxBytes });
  return {
    messageText,
    messageBytes,
    messageHex: bytesToHex(messageBytes),
    signatureBytes,
    signatureHex: bytesToHex(signatureBytes),
    context: PQ_FREEZE_CONTEXT,
    nonce,
    expiry,
  };
}

export function verifyPqEmergencyFreeze(params: {
  publicKeyHex: string;
  messageHex: string;
  signatureHex: string;
  /** When given, the message must also parse as a bound v2 freeze for
   * exactly this contract/sponsor/beneficiary and be unexpired. */
  expected?: { contractId: string; sponsor: string; beneficiary: string };
}): boolean {
  const pk = hexToBytes(params.publicKeyHex);
  const msg = hexToBytes(params.messageHex);
  const sig = hexToBytes(params.signatureHex);
  if (params.expected) {
    try {
      parsePqFreezeMessage(new TextDecoder().decode(msg), params.expected);
    } catch {
      return false;
    }
  }
  const ctx = new TextEncoder().encode(PQ_FREEZE_CONTEXT);
  return ml_dsa65.verify(sig, msg, pk, { context: ctx });
}
