/**
 * ngPAY Orbit — executed split after x402 facilitator settlement.
 *
 * Problem this closes: the x402 exact scheme settles a plain SEP-41 transfer
 * to the router contract `C...` address (`payTo` cannot be a link's CAP-84
 * `W...` muxed address — the facilitator rejects it), while the router's
 * `route_deposit` pulls FROM the payer. Settled funds therefore sit in the
 * router and the receipt split is allocation only.
 *
 * Fix: after facilitator settlement, the server (holding the settler key,
 * testnet only) invokes `ngpay_router.sweep_settlement`, which moves the
 * settled amount out of the router's own balance to the link's owner wallet /
 * yield vault / spend sink per its bps, idempotently keyed by a
 * `settlement_ref` derived from the settlement tx hash. Only a confirmed
 * sweep tx lets a receipt claim `settlement: "executed_split"`.
 *
 * Honesty rules (BRAND.md claims):
 * - Mock mode NEVER claims executed split.
 * - No settler secret configured => allocation-only, reason stated.
 * - Sweep failure/unconfirmed => allocation-only wording stays; the
 *   settlement itself still succeeded and the resource is still delivered.
 * - Mainnet config is refused outright (testnet prototype).
 * - The settler secret is never logged or returned.
 *
 * Pure helpers are exported for offline unit tests
 * (scripts/test-agent-payments.ts); the on-chain invoker is injectable.
 */
import { createHash } from "node:crypto";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "./stellar-config";

/** Router error code for SettlementAlreadySwept (contracts/ngpay_router). */
export const ROUTER_ERROR_ALREADY_SWEPT = 10;

export type ExecutedSplitSkipReason =
  | "mock_mode"
  | "no_link"
  | "missing_settlement_tx"
  | "settler_not_configured"
  | "mainnet_refused"
  | "already_swept"
  | "sweep_unconfirmed"
  | "sweep_failed";

export interface SweepBreakdownAtomic {
  linkId: string;
  totalAtomic: string;
  toWalletAtomic: string;
  toYieldAtomic: string;
  toSpendAtomic: string;
}

export type ExecutedSplitResult =
  | {
      executed: true;
      sweepTxHash: string;
      sweepExplorerUrl: string;
      settlementRef: string;
      breakdown: SweepBreakdownAtomic;
    }
  | {
      executed: false;
      reason: ExecutedSplitSkipReason;
      detail: string;
      settlementRef?: string;
      /** Present when a sweep tx was submitted but not confirmed in time. */
      sweepTxHash?: string;
      sweepExplorerUrl?: string;
    };

export interface SweepInvokeArgs {
  settlerSecret: string;
  routerContractId: string;
  linkId: string;
  asset: string;
  amountAtomic: string;
  settlementRef: string; // 64-char hex (32 bytes)
}

export type SweepInvoker = (
  args: SweepInvokeArgs
) => Promise<{ hash: string; returnValue: unknown }>;

/* --------------------------- pure helpers ------------------------------- */

/**
 * Deterministic idempotency key for one facilitator settlement.
 * Domain-separated sha256 over router + link + asset + amount + settlement
 * tx hash, so the same settlement always derives the same ref (replay is
 * rejected on-chain) and different settlements never collide in practice.
 */
export function deriveSettlementRef(input: {
  settlementTxHash: string;
  linkId: string;
  asset: string;
  amountAtomic: string;
  routerContractId: string;
}): string {
  const material = [
    "ngpay-orbit:sweep:v1",
    input.routerContractId.trim(),
    String(input.linkId).trim(),
    input.asset.trim(),
    String(input.amountAtomic).trim(),
    input.settlementTxHash.trim().toLowerCase(),
  ].join(":");
  return createHash("sha256").update(material, "utf8").digest("hex");
}

/** Validate + decode a 64-char hex settlement ref into 32 bytes. */
export function settlementRefBytes(refHex: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(refHex)) {
    throw new Error("settlement_ref must be 64 hex characters (32 bytes).");
  }
  return Buffer.from(refHex, "hex");
}

/**
 * The breakdown the contract will produce: yield/spend floored, rounding
 * remainder to the wallet. NOTE this intentionally differs from
 * `splitAtomic` in agent-payments.ts (largest-remainder) — when a sweep is
 * executed, the contract's numbers are authoritative and receipts must show
 * those, not the allocation estimate.
 */
export function expectedSweepBreakdown(
  linkId: string,
  totalAtomic: bigint,
  bps: { wallet: number; savings: number; spend: number }
): SweepBreakdownAtomic {
  if (bps.wallet + bps.savings + bps.spend !== 10_000) {
    throw new Error("Split basis points must sum to 10,000.");
  }
  const toYield = (totalAtomic * BigInt(bps.savings)) / 10_000n;
  const toSpend = (totalAtomic * BigInt(bps.spend)) / 10_000n;
  const toWallet = totalAtomic - toYield - toSpend;
  return {
    linkId: String(linkId),
    totalAtomic: totalAtomic.toString(),
    toWalletAtomic: toWallet.toString(),
    toYieldAtomic: toYield.toString(),
    toSpendAtomic: toSpend.toString(),
  };
}

/** Parse the contract's SplitBreakdown return value (snake_case fields). */
export function parseSweepReturnValue(
  value: unknown
): SweepBreakdownAtomic | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const pick = (...keys: string[]): string | null => {
    for (const k of keys) {
      const raw = v[k];
      if (typeof raw === "bigint") return raw.toString();
      if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
      if (typeof raw === "string" && /^-?\d+$/.test(raw)) return raw;
    }
    return null;
  };
  const linkId = pick("link_id", "linkId");
  const totalAtomic = pick("total_amount", "totalAtomic");
  const toWalletAtomic = pick("to_wallet", "toWallet");
  const toYieldAtomic = pick("to_yield", "toYield");
  const toSpendAtomic = pick("to_spend", "toSpend");
  if (
    linkId === null ||
    totalAtomic === null ||
    toWalletAtomic === null ||
    toYieldAtomic === null ||
    toSpendAtomic === null
  ) {
    return null;
  }
  // Conservation sanity check: never report a breakdown that does not sum.
  if (
    BigInt(toWalletAtomic) + BigInt(toYieldAtomic) + BigInt(toSpendAtomic) !==
    BigInt(totalAtomic)
  ) {
    return null;
  }
  return { linkId, totalAtomic, toWalletAtomic, toYieldAtomic, toSpendAtomic };
}

/** True if an RPC/simulation error is the contract's already-swept replay. */
export function isAlreadySweptError(message: string): boolean {
  return (
    /SettlementAlreadySwept/i.test(message) ||
    new RegExp(
      `Error\\(Contract,\\s*#${ROUTER_ERROR_ALREADY_SWEPT}\\)`
    ).test(message)
  );
}

/** True when config points at mainnet — sweeps are testnet-only. */
export function isMainnetSweepConfig(
  env: Record<string, string | undefined> = process.env
): boolean {
  const network = (env.NEXT_PUBLIC_STELLAR_NETWORK || "testnet").toLowerCase();
  const passphrase = env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE || "";
  return (
    network !== "testnet" ||
    STELLAR_CONFIG.network !== "testnet" ||
    /public global stellar network/i.test(passphrase)
  );
}

/** True when a settler secret is configured (value never leaves this check). */
export function isSettlerConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return !!(env.NGPAY_SETTLER_SECRET || "").trim();
}

export interface SweepDecisionInput {
  mode: "mock" | "facilitator";
  linkId?: string | null;
  settlementTxHash?: string | null;
  env?: Record<string, string | undefined>;
}

/**
 * Pure gate: should we even attempt a sweep? Order matters — mock and
 * mainnet refusals come before configuration checks so receipts never imply
 * execution was possible when it was not.
 */
export function decideSweepAttempt(
  input: SweepDecisionInput
): { attempt: true } | { attempt: false; reason: ExecutedSplitSkipReason; detail: string } {
  const env = input.env ?? process.env;
  if (input.mode === "mock") {
    return {
      attempt: false,
      reason: "mock_mode",
      detail: "Mock mode: no funds moved, no on-chain split executed.",
    };
  }
  if (isMainnetSweepConfig(env)) {
    return {
      attempt: false,
      reason: "mainnet_refused",
      detail:
        "Executed split is a Stellar Testnet prototype; mainnet configuration is refused.",
    };
  }
  if (!input.linkId) {
    return {
      attempt: false,
      reason: "no_link",
      detail:
        "Settlement was not attributed to an Orbit Link, so there is no split to execute; funds remain in the router contract.",
    };
  }
  if (!input.settlementTxHash) {
    return {
      attempt: false,
      reason: "missing_settlement_tx",
      detail:
        "Facilitator settlement returned no transaction hash, so no idempotent sweep reference can be derived.",
    };
  }
  if (!isSettlerConfigured(env)) {
    return {
      attempt: false,
      reason: "settler_not_configured",
      detail:
        "NGPAY_SETTLER_SECRET is not set on the server; the split is the link allocation of the settled amount, not yet executed on-chain.",
    };
  }
  return { attempt: true };
}

/* ------------------------- on-chain execution --------------------------- */

/** Default invoker: sign `sweep_settlement` with the settler keypair. */
export async function invokeSweepOnChain(
  args: SweepInvokeArgs
): Promise<{ hash: string; returnValue: unknown }> {
  const [{ Keypair, xdr }, client] = await Promise.all([
    import("@stellar/stellar-sdk"),
    import("./soroban-client"),
  ]);
  const keypair = Keypair.fromSecret(args.settlerSecret);
  return client.invokeContractWithKeypair({
    keypair,
    contractId: args.routerContractId,
    method: "sweep_settlement",
    args: [
      client.addressScVal(keypair.publicKey()),
      client.u64ScVal(BigInt(args.linkId)),
      client.addressScVal(args.asset),
      client.i128ScVal(BigInt(args.amountAtomic)),
      // BytesN<32> encodes as scvBytes of exactly 32 bytes.
      xdr.ScVal.scvBytes(settlementRefBytes(args.settlementRef)),
    ],
  });
}

/**
 * Attempt `sweep_settlement` for an explicit, already-derived settlement
 * reference. This is the recovery path (src/lib/sweep-recovery.ts): the
 * same ref is reused on every retry, so the contract's idempotency record
 * makes retries safe — a second success is impossible, it returns
 * `already_swept`. Never throws. `executed: true` only on a confirmed
 * sweep tx. Mainnet config and a missing settler secret refuse before the
 * invoker is touched.
 */
export async function attemptSweepWithSettlementRef(params: {
  linkId: string;
  asset: string;
  amountAtomic: string;
  settlementRef: string;
  splitBps?: { wallet: number; savings: number; spend: number };
  routerContractId?: string;
  env?: Record<string, string | undefined>;
  invoke?: SweepInvoker;
}): Promise<ExecutedSplitResult> {
  const env = params.env ?? process.env;
  const settlementRef = params.settlementRef.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(settlementRef)) {
    return {
      executed: false,
      reason: "sweep_failed",
      detail: "settlement_ref must be 64 hex characters (32 bytes); refusing to sweep.",
    };
  }
  if (isMainnetSweepConfig(env)) {
    return {
      executed: false,
      reason: "mainnet_refused",
      detail:
        "Executed split is a Stellar Testnet prototype; mainnet configuration is refused.",
      settlementRef,
    };
  }
  if (!isSettlerConfigured(env)) {
    return {
      executed: false,
      reason: "settler_not_configured",
      detail:
        "NGPAY_SETTLER_SECRET is not set on the server; the settled amount remains in the router until the settler secret is configured and the sweep is retried.",
      settlementRef,
    };
  }
  const routerContractId =
    params.routerContractId || STELLAR_CONFIG.contracts.router;

  try {
    const invoke = params.invoke ?? invokeSweepOnChain;
    const res = await invoke({
      // Server-only secret; passed to the signer, never logged/returned.
      settlerSecret: (env.NGPAY_SETTLER_SECRET || "").trim(),
      routerContractId,
      linkId: params.linkId as string,
      asset: params.asset,
      amountAtomic: params.amountAtomic,
      settlementRef,
    });
    if (res.returnValue === null || res.returnValue === undefined) {
      // Submitted but not confirmed within the polling window: do not claim
      // execution. The ref makes a later retry safe (no double-pay).
      return {
        executed: false,
        reason: "sweep_unconfirmed",
        detail:
          "Sweep transaction was submitted but not confirmed in time; the split is not yet claimed as executed. Retrying with the same settlement reference is safe.",
        settlementRef,
        sweepTxHash: res.hash,
        sweepExplorerUrl: stellarExpertTxUrl(res.hash),
      };
    }
    const breakdown =
      parseSweepReturnValue(res.returnValue) ??
      (params.splitBps
        ? expectedSweepBreakdown(
            params.linkId as string,
            BigInt(params.amountAtomic),
            params.splitBps
          )
        : null);
    if (!breakdown) {
      return {
        executed: false,
        reason: "sweep_unconfirmed",
        detail:
          "Sweep transaction confirmed but its breakdown could not be parsed; not claiming executed split amounts.",
        settlementRef,
        sweepTxHash: res.hash,
        sweepExplorerUrl: stellarExpertTxUrl(res.hash),
      };
    }
    return {
      executed: true,
      sweepTxHash: res.hash,
      sweepExplorerUrl: stellarExpertTxUrl(res.hash),
      settlementRef,
      breakdown,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isAlreadySweptError(message)) {
      return {
        executed: false,
        reason: "already_swept",
        detail:
          "This settlement was already swept on-chain (idempotency reference recorded); refusing to pay out twice.",
        settlementRef,
      };
    }
    // Deliberately generic: RPC errors can echo request material; the
    // receipt gets a safe summary, details belong in server logs without
    // the secret (which is never part of the error path here).
    console.error(
      `[ngpay] sweep_settlement failed for link ${params.linkId} ref ${settlementRef.slice(0, 12)}…: ${message.slice(0, 300)}`
    );
    return {
      executed: false,
      reason: "sweep_failed",
      detail:
        "Settled to the router, but the on-chain split sweep failed; the split shown is the link allocation. The sweep can be retried safely with the same settlement reference.",
      settlementRef,
    };
  }
}

/**
 * Attempt the executed split for one facilitator settlement. Never throws:
 * the payment has already settled, so a sweep problem must degrade the
 * receipt wording, not fail delivery. `executed: true` is returned only
 * when the sweep transaction is confirmed on-chain (non-null return value
 * from the polling submit path). A non-executed result after settlement
 * is the caller's cue to persist a pending recovery record
 * (src/lib/sweep-recovery.ts) — note `settler_not_configured` results
 * carry no settlementRef, so the caller derives it with
 * `deriveSettlementRef` for the record.
 */
export async function executeSplitAfterSettlement(params: {
  mode: "mock" | "facilitator";
  linkId?: string | null;
  asset: string;
  amountAtomic: string;
  settlementTxHash: string | null;
  splitBps?: { wallet: number; savings: number; spend: number };
  routerContractId?: string;
  env?: Record<string, string | undefined>;
  invoke?: SweepInvoker;
}): Promise<ExecutedSplitResult> {
  const env = params.env ?? process.env;
  const decision = decideSweepAttempt({
    mode: params.mode,
    linkId: params.linkId,
    settlementTxHash: params.settlementTxHash,
    env,
  });
  if (!decision.attempt) {
    return { executed: false, reason: decision.reason, detail: decision.detail };
  }

  const routerContractId =
    params.routerContractId || STELLAR_CONFIG.contracts.router;
  const settlementRef = deriveSettlementRef({
    settlementTxHash: params.settlementTxHash as string,
    linkId: params.linkId as string,
    asset: params.asset,
    amountAtomic: params.amountAtomic,
    routerContractId,
  });

  return attemptSweepWithSettlementRef({
    linkId: params.linkId as string,
    asset: params.asset,
    amountAtomic: params.amountAtomic,
    settlementRef,
    splitBps: params.splitBps,
    routerContractId,
    env,
    invoke: params.invoke,
  });
}
