/**
 * Shared x402 resource handler (Stellar Testnet prototype).
 *
 * Flow (x402 v2, exact scheme on Stellar):
 *  1. No PAYMENT-SIGNATURE header -> HTTP 402 + PAYMENT-REQUIRED header.
 *  2. With header -> reserve daily-cap headroom + the payment proof in
 *     the agent store (Durable Object; KV/memory fallback), verify +
 *     settle via Built on Stellar facilitator (or labelled mock verifier
 *     when no facilitator key is configured), confirm the reservation,
 *     then deliver the resource with a receipt. Any settlement failure
 *     releases the reservation: proof and cap headroom are not burned.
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
 * keep the honest allocation-only wording (see docs/x402-mcp.md). A
 * non-executed sweep after settlement persists a pending recovery record
 * (src/lib/sweep-recovery.ts) so the stranded amount can be retried with
 * the same settlementRef via the authenticated admin endpoint, plus a
 * bounded opportunistic auto-retry of older pending records.
 */
import { NextRequest, NextResponse } from "next/server";
import {
  buildPaymentRequirements,
  confirmAgentPayment,
  decodeHeader,
  encodeHeader,
  facilitatorVerifyAndSettle,
  humanError,
  loadAgentPaymentConfig,
  proofIdFor,
  releaseAgentPayment,
  reserveAgentPayment,
  splitAtomic,
  verifyMockPayment,
} from "./agent-payments";
import { getOracleSnapshot, getRouterLinkById } from "./orbit-service";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "./stellar-config";
import { loadRateLimitConfig } from "./agent-security";
import {
  enforceRateLimit,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "./rate-limit";
import { humanizeError } from "./human-errors";
import { executeSplitAfterSettlement } from "./executed-split";
import {
  maybeAutoRetryOldestPending,
  recordSweepOutcomeSafe,
} from "./sweep-recovery";

export async function handleX402Resource(
  req: NextRequest,
  opts: { linkId?: string; resourceName: string }
): Promise<NextResponse> {
  const cfg = loadAgentPaymentConfig();
  const resource = req.nextUrl.pathname;
  // Global limiter (bug M1), fail-closed: x402 settles payments, so it
  // never runs unthrottled.
  const rl = await enforceRateLimit({
    scope: "x402",
    key: requestClientKey(req),
    limit: loadRateLimitConfig().x402PerMinute,
    fail: "closed",
    hostname: requestHostname(req),
  });
  const refusal = rateLimitRefusal(rl, {
    error:
      rl.status === 503
        ? "Rate limiter unavailable; payments are briefly paused. No funds moved."
        : "Rate limit exceeded. Slow down and retry.",
    code: rl.status === 503 ? "rate_limiter_unavailable" : "rate_limited",
  });
  if (refusal) return refusal;

  // Bad link id is a 404, not a 400 internal_error (Low).
  if (opts.linkId && !/^\d+$/.test(opts.linkId.trim())) {
    return NextResponse.json(
      {
        error: "This payment link doesn't exist. Check the link and try again.",
        code: "link_not_found",
        linkId: opts.linkId,
      },
      { status: 404 }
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
      let data;
      try {
        data = await getRouterLinkById(opts.linkId);
      } catch (err) {
        if (humanizeError(err, { surface: "checkout" }).code === "LINK_NOT_FOUND") {
          return NextResponse.json(
            {
              error: "This payment link doesn't exist. Check the link and try again.",
              code: "link_not_found",
              linkId: opts.linkId,
            },
            { status: 404 }
          );
        }
        throw err;
      }
      linkAddress = data.muxedAddress;
      const link = data.link as Record<string, unknown>;
      // Prevention: never settle an asset the link cannot sweep. A USDC
      // settlement attributed to an XLM-asset link strands in the router
      // (AssetMismatch) — refuse BEFORE the 402 challenge so no money moves.
      if (typeof link.asset === "string" && link.asset !== cfg.asset) {
        return NextResponse.json(
          {
            error: `Link ${opts.linkId} is registered for a different asset than x402 settles; paying it would strand funds in the router. Use a link registered for the settlement asset (e.g. the USDC link) instead.`,
            code: "link_asset_mismatch",
            linkId: opts.linkId,
            linkAsset: link.asset,
            settlementAsset: cfg.asset,
          },
          { status: 422 }
        );
      }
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

    let payload: unknown;
    try {
      payload = decodeHeader(signature);
    } catch {
      return NextResponse.json(
        { error: "PAYMENT-SIGNATURE header is not valid base64 JSON.", code: "bad_payment_header" },
        { status: 400 }
      );
    }

    // Guardrails + reserve BEFORE settlement: daily-cap headroom and the
    // payment proof are held atomically (Durable Object store), so
    // concurrent payments cannot overshoot the cap or double-deliver,
    // and a failed settlement releases both instead of burning them.
    const proofId = proofIdFor(payload);
    const reserved = await reserveAgentPayment(cfg, {
      amountUsd: cfg.priceUsd,
      linkId: opts.linkId,
      recipient: linkAddress || payTo,
      humanConfirmed: req.headers.get("x-human-confirmed") === "true",
      proofId,
    });
    if (!reserved.ok) {
      return NextResponse.json(
        { error: reserved.error, code: reserved.code },
        { status: 409 }
      );
    }
    const reservation = reserved.reservation;

    let txHash: string | null = null;
    let payer: string | null = null;
    try {
      if (cfg.mode === "mock") {
        payer = verifyMockPayment(payload, requirements).payer;
        txHash = null; // never fabricate an on-chain hash
      } else {
        const settled = await facilitatorVerifyAndSettle(cfg, payload, requirements);
        if (!settled.success) {
          await releaseAgentPayment(reservation);
          return NextResponse.json(
            { error: settled.errorReason || "Payment could not be settled.", code: "settlement_failed" },
            { status: 402, headers: { "PAYMENT-REQUIRED": encodeHeader(challenge) } }
          );
        }
        txHash = settled.transaction || null;
        payer = settled.payer || null;
      }
    } catch (err) {
      await releaseAgentPayment(reservation);
      throw err;
    }
    // Settlement succeeded: burn the proof + make the spend durable.
    await confirmAgentPayment(reservation);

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

    // Sweep recovery bookkeeping: a failed/unconfirmed/unconfigured sweep
    // after settlement persists a pending recovery record (same
    // settlementRef, idempotent retry via the admin endpoint); a
    // confirmed sweep marks it recovered. Never throws, never blocks
    // delivery. Mock mode records nothing (no funds moved).
    const sweepRecovery = await recordSweepOutcomeSafe({
      mode: cfg.mode,
      linkId: opts.linkId || null,
      asset: requirements.asset,
      amountAtomic: requirements.amount,
      settlementTxHash: txHash,
      routerContractId: payTo,
      result: executedSplit,
    });

    // Bounded opportunistic healing: at most one older pending record,
    // cooldown/attempt-capped, settler-configured only, failure never
    // affects this request. See maybeAutoRetryOldestPending.
    const autoRetry =
      cfg.mode === "facilitator"
        ? await maybeAutoRetryOldestPending({
            excludeSettlementRef: sweepRecovery.settlementRef,
          })
        : null;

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
    let fxFreshness: string | null = null;
    try {
      const oracle = await getOracleSnapshot();
      fxFreshness = oracle.freshness.verdict;
      // Stale FX: omit the NGN equivalent rather than quote from an
      // old rate (bug M6). The USD settlement itself is unaffected.
      ngnPerUsd = oracle.freshness.quoteUsable ? oracle.fx.ngnPerUsd : null;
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
      // Recovery record for this settlement (pending = stranded in the
      // router, retryable with the same settlementRef; durable=false
      // means the memory fallback is in use and the record is NOT
      // restart-safe). See docs/x402-mcp.md "Sweep recovery".
      sweepRecovery,
      sweepAutoRetry: autoRetry
        ? {
            attempted: true,
            settlementRef: autoRetry.record.settlementRef,
            terminal: autoRetry.terminal,
            reason: autoRetry.reason,
          }
        : { attempted: false },
      payTo,
      payer,
      amountUsd: cfg.priceUsd,
      amountNgn: ngnPerUsd ? Math.round(cfg.priceUsd * ngnPerUsd) : null,
      fxFreshness,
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
              : "Settled to the ngPAY router contract and attributed to this link; this is the link allocation of the settled amount, not yet an executed on-chain split (see executedSplit.reason; a pending sweep-recovery record is persisted for idempotent retry — see sweepRecovery and docs/x402-mcp.md).",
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
