/**
 * Shared x402 resource handler (Stellar Testnet prototype).
 *
 * Flow (x402 v2, exact scheme on Stellar):
 *  1. No PAYMENT-SIGNATURE header -> HTTP 402 + PAYMENT-REQUIRED header.
 *  2. With header -> verify + settle via Built on Stellar facilitator
 *     (or labelled mock verifier when no facilitator key is configured),
 *     replay-check the proof, then deliver the resource with a receipt.
 *
 * Settlement design: payTo is always the router contract C... address.
 * Settling directly to a link's CAP-84 W... muxed address was rejected by
 * the facilitator's event validation
 * (invalid_exact_stellar_payload_event_not_transfer, live test 2026-12-30),
 * so link payments settle to the router and are attributed to the link via
 * challenge metadata (ngpayLinkId + ngpayLinkAddress) and the receipt.
 * Executed split: after facilitator settlement the server invokes the
 * router's settler-authorized, idempotent `sweep_settlement`
 * (src/lib/executed-split.ts), moving the settled amount from the router to
 * the link's wallet/savings/spend destinations. The receipt claims
 * `settlement: "executed_split"` ONLY when that sweep tx is confirmed;
 * mock mode, a missing NGPAY_SETTLER_SECRET, or a failed/unconfirmed sweep
 * keep the honest allocation-only wording (see docs/x402-mcp.md).
 */
import { NextRequest, NextResponse } from "next/server";
import {
  buildPaymentRequirements,
  checkSpendGuardrailsAsync,
  claimProofIdAsync,
  decodeHeader,
  encodeHeader,
  facilitatorVerifyAndSettle,
  humanError,
  loadAgentPaymentConfig,
  proofIdFor,
  recordSpendUsdAsync,
  splitAtomic,
  verifyMockPayment,
} from "./agent-payments";
import { getOracleSnapshot, getRouterLinkById } from "./orbit-service";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "./stellar-config";
import { clientKey, loadRateLimitConfig, rateLimiterFor } from "./agent-security";
import { executeSplitAfterSettlement } from "./executed-split";

export async function handleX402Resource(
  req: NextRequest,
  opts: { linkId?: string; resourceName: string }
): Promise<NextResponse> {
  const cfg = loadAgentPaymentConfig();
  const resource = req.nextUrl.pathname;
  const rl = rateLimiterFor("x402", loadRateLimitConfig().x402PerMinute).check(
    clientKey(req.headers)
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Slow down and retry.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }
  try {
    // payTo is always the router contract: facilitator settlement to a
    // link's W... muxed address fails event validation (see header). The
    // link's W... address travels as attribution metadata instead.
    const payTo: string = STELLAR_CONFIG.contracts.router;
    let linkAddress: string | undefined;
    let splitBps = { wallet: 6000, savings: 2500, spend: 1500 };
    if (opts.linkId) {
      const data = await getRouterLinkById(opts.linkId);
      linkAddress = data.muxedAddress;
      const link = data.link as Record<string, unknown>;
      const w = Number(link.split_wallet_bps);
      const y = Number(link.split_yield_bps);
      const s = Number(link.split_spend_bps);
      if (w + y + s === 10_000) splitBps = { wallet: w, savings: y, spend: s };
    }

    const challenge = buildPaymentRequirements(cfg, {
      payTo,
      linkId: opts.linkId,
      linkAddress,
      resource,
    });
    const requirements = challenge.accepts[0];

    const signature =
      req.headers.get("payment-signature") || req.headers.get("x-payment");
    if (!signature) {
      return NextResponse.json(
        {
          ...challenge,
          mode: cfg.mode,
          notice:
            cfg.mode === "mock"
              ? "MOCK MODE (testnet prototype): no facilitator key configured, payments are simulated and no funds move."
              : "Testnet only. No real funds move.",
          priceUsd: cfg.priceUsd,
        },
        {
          status: 402,
          headers: { "PAYMENT-REQUIRED": encodeHeader(challenge) },
        }
      );
    }

    // Guardrails before any settlement attempt.
    await checkSpendGuardrailsAsync(cfg, {
      amountUsd: cfg.priceUsd,
      linkId: opts.linkId,
      recipient: linkAddress || payTo,
      humanConfirmed: req.headers.get("x-human-confirmed") === "true",
    });

    let payload: unknown;
    try {
      payload = decodeHeader(signature);
    } catch {
      return NextResponse.json(
        { error: "PAYMENT-SIGNATURE header is not valid base64 JSON.", code: "bad_payment_header" },
        { status: 400 }
      );
    }

    // Replay protection: one proof unlocks one delivery.
    const proofId = proofIdFor(payload);
    if (!(await claimProofIdAsync(proofId))) {
      return NextResponse.json(
        {
          error: "This payment proof has already been used. Pay again for another delivery.",
          code: "replay_rejected",
        },
        { status: 409 }
      );
    }

    let txHash: string | null = null;
    let payer: string | null = null;
    if (cfg.mode === "mock") {
      payer = verifyMockPayment(payload, requirements).payer;
      txHash = null; // never fabricate an on-chain hash
    } else {
      const settled = await facilitatorVerifyAndSettle(cfg, payload, requirements);
      if (!settled.success) {
        return NextResponse.json(
          { error: settled.errorReason || "Payment could not be settled.", code: "settlement_failed" },
          { status: 402, headers: { "PAYMENT-REQUIRED": encodeHeader(challenge) } }
        );
      }
      txHash = settled.transaction || null;
      payer = settled.payer || null;
    }
    await recordSpendUsdAsync(cfg.priceUsd);

    // Executed split: sweep the just-settled amount out of the router to
    // the link's destinations. Never throws and never blocks delivery —
    // a non-executed result simply keeps allocation-only receipt wording.
    const executedSplit = await executeSplitAfterSettlement({
      mode: cfg.mode,
      linkId: opts.linkId || null,
      asset: requirements.asset,
      amountAtomic: requirements.amount,
      settlementTxHash: txHash,
      splitBps,
    });

    const totalAtomic = BigInt(requirements.amount);
    // When the sweep executed, the contract's breakdown is authoritative
    // (remainder-to-wallet), not the largest-remainder allocation estimate.
    const split = executedSplit.executed
      ? {
          wallet: BigInt(executedSplit.breakdown.toWalletAtomic),
          savings: BigInt(executedSplit.breakdown.toYieldAtomic),
          spend: BigInt(executedSplit.breakdown.toSpendAtomic),
        }
      : splitAtomic(totalAtomic, splitBps);
    const toUsd = (a: bigint) => Number(a) / 10 ** cfg.assetDecimals;
    let ngnPerUsd: number | null = null;
    try {
      ngnPerUsd = (await getOracleSnapshot()).fx.ngnPerUsd;
    } catch {
      ngnPerUsd = null;
    }

    const receipt = {
      mode: cfg.mode,
      network: "stellar:testnet",
      linkId: opts.linkId || null,
      linkAddress: linkAddress || null,
      settledTo: payTo,
      settlement: executedSplit.executed
        ? "executed_split"
        : opts.linkId
          ? "router_attributed_to_link"
          : "router",
      executedSplit,
      payTo,
      payer,
      amountUsd: cfg.priceUsd,
      amountNgn: ngnPerUsd ? Math.round(cfg.priceUsd * ngnPerUsd) : null,
      amountAtomic: requirements.amount,
      asset: requirements.asset,
      split: {
        walletUsd: toUsd(split.wallet),
        savingsUsd: toUsd(split.savings),
        spendUsd: toUsd(split.spend),
        bps: splitBps,
        note:
          cfg.mode === "mock"
            ? "Simulated allocation (mock mode). No funds moved."
            : executedSplit.executed
              ? `Executed on-chain: settled to the ngPAY router, then swept to this link's wallet/savings/spend destinations (sweep tx ${executedSplit.sweepTxHash}). Amounts are the contract's breakdown.`
              : "Settled to the ngPAY router contract and attributed to this link; this is the link allocation of the settled amount, not yet an executed on-chain split (see executedSplit.reason and docs/x402-mcp.md).",
      },
      txHash,
      explorerUrl: txHash ? stellarExpertTxUrl(txHash) : null,
      proofId,
    };

    return NextResponse.json(
      {
        resource: opts.resourceName,
        data: {
          message:
            "Paid resource delivered. ngPAY Orbit — money that routes itself. One link. Every destination. (Stellar Testnet prototype; Web + Telegram parity.)",
          deliveredAt: new Date().toISOString(),
        },
        receipt,
      },
      { headers: { "PAYMENT-RESPONSE": encodeHeader(receipt) } }
    );
  } catch (err) {
    const { error, code } = humanError(err);
    const status = code === "mainnet_refused" ? 503 : 400;
    return NextResponse.json({ error, code }, { status });
  }
}
