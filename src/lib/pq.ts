import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

/**
 * Exact FIPS 204 domain separation context enforced inside
 * `contracts/ngpay_policy_vault/src/lib.rs` (`pq_emergency_freeze`).
 */
export const PQ_FREEZE_CONTEXT = "ngPAY-PQ-FREEZE-v1";

export interface PqGuardianKeypair {
  publicKeyHex: string;
  secretKeyHex: string;
  publicKeyBytes: Uint8Array;
  secretKeyBytes: Uint8Array;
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
 * Signs an emergency freeze payload with FIPS 204 ML-DSA-65 using the
 * contract's exact domain context (`ngPAY-PQ-FREEZE-v1`).
 * Produces a 3,309-byte signature (`BytesN<3309>`) verifiable on-chain by
 * Stellar Protocol 30's native `env.crypto().ml_dsa_65_verify`.
 */
export function signPqEmergencyFreeze(params: {
  secretKeyHex: string;
  sponsor: string;
  beneficiary: string;
  reason?: string;
}): {
  messageText: string;
  messageBytes: Uint8Array;
  messageHex: string;
  signatureBytes: Uint8Array;
  signatureHex: string;
  context: string;
} {
  const sk = hexToBytes(params.secretKeyHex);
  if (sk.length !== 4032) {
    throw new Error(
      `Invalid ML-DSA-65 secret key length: expected 4032 bytes, got ${sk.length}`
    );
  }
  const reason = params.reason?.trim() || "emergency-lock";
  const messageText = `FREEZE:${params.sponsor}:${params.beneficiary}:${reason}`;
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
  };
}

export function verifyPqEmergencyFreeze(params: {
  publicKeyHex: string;
  messageHex: string;
  signatureHex: string;
}): boolean {
  const pk = hexToBytes(params.publicKeyHex);
  const msg = hexToBytes(params.messageHex);
  const sig = hexToBytes(params.signatureHex);
  const ctx = new TextEncoder().encode(PQ_FREEZE_CONTEXT);
  return ml_dsa65.verify(sig, msg, pk, { context: ctx });
}
