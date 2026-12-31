import { NextRequest, NextResponse } from "next/server";
import {
  authorizeAdminRequest,
  loadAdminAuthConfig,
  loadRateLimitConfig,
} from "@/lib/agent-security";
import {
  enforceRateLimit,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";
import { getRouterLinkById } from "@/lib/orbit-service";
import {
  ensurePendingSweepRecord,
  getSweepRecoveryStore,
  parseRescueParams,
  parseSweepRecoveryParams,
  rescueMismatchedSettlement,
  retryPendingSweeps,
  retrySweepRecovery,
  SweepRecoveryConflictError,
  SweepRecoveryValidationError,
  type SweepRecoveryStatus,
  type SweepRetryOutcome,
} from "@/lib/sweep-recovery";

export const dynamic = "force-dynamic";

/**
 * Admin sweep recovery (Stellar Testnet prototype) — operator only.
 *
 * Auth: Authorization: Bearer <NGPAY_ADMIN_API_KEY>, fail-closed
 * (503 when unset, 401 when wrong; no public access, ever). Rate limited
 * per IP/key before auth, like /api/mcp. See docs/x402-mcp.md.
 *
 * GET  ?status=pending|recovered|already_swept|all&limit=N
 *      -> store kind/durability, counts, records (oldest first).
 * POST { action: "retry", settlementRef }
 *      -> retry one stored pending record (same ref, idempotent).
 * POST { action: "retry_all", limit? }   (limit capped at 10)
 *      -> retry oldest pending records sequentially.
 * POST { action: "recover", settlementRef, linkId, asset, amountAtomic,
 *        settlementTxHash?, routerContractId? }
 *      -> explicit-parameter recovery for settlements that predate
 *         record persistence: records (binding immutable) then retries.
 * POST { action: "record", ...same params }
 *      -> persist a pending record without attempting a sweep yet.
 * POST { action: "rescue", originalLinkId, destinationLinkId, asset,
 *        amountAtomic, settlementTxHash }
 *      -> mismatched-asset rescue: settlement attributed to a link whose
 *         asset differs from the settled asset is swept (same idempotent
 *         ref derived from the original binding) to a destination link
 *         whose asset matches. Links verified on-chain first.
 *
 * Authorized, well-formed requests return 200 with the outcome in the
 * body (executed / terminal / reason) — including settler_not_configured,
 * where the record stays pending for a later retry. Validation -> 400,
 * unknown settlementRef -> 404, binding conflict -> 409.
 */

async function guard(req: NextRequest): Promise<NextResponse | null> {
  const authHeader = req.headers.get("authorization");
  // Global limiter before auth (bug M1), fail-closed: this endpoint can
  // trigger settler sweeps, so it never runs unthrottled.
  const rl = await enforceRateLimit({
    scope: "admin",
    key: requestClientKey(req),
    limit: loadRateLimitConfig().adminPerMinute,
    fail: "closed",
    hostname: requestHostname(req),
  });
  const refusal = rateLimitRefusal(rl, {
    error:
      rl.status === 503
        ? "Rate limiter unavailable; admin endpoint is refusing requests."
        : "Rate limit exceeded. Slow down and retry.",
    code: rl.status === 503 ? "rate_limiter_unavailable" : "rate_limited",
  });
  if (refusal) return refusal;
  const decision = authorizeAdminRequest(loadAdminAuthConfig(), authHeader);
  if (!decision.allowed) {
    return NextResponse.json(
      { error: decision.error, code: decision.code },
      { status: decision.status }
    );
  }
  return null;
}

function storeMeta() {
  const store = getSweepRecoveryStore();
  return {
    storeKind: store.kind,
    durable: store.kind === "kv",
    ...(store.kind === "memory"
      ? {
          warning:
            "Memory fallback: recovery records are in-process only (reset on restart, not shared across isolates). Bind the AGENT_STORE KV namespace for durable records.",
        }
      : {}),
  };
}

function outcomeBody(o: SweepRetryOutcome) {
  return {
    executed: o.executed,
    terminal: o.terminal,
    reason: o.reason,
    detail: o.detail,
    ...(o.skipped ? { skipped: o.skipped } : {}),
    sweepTxHash: o.sweepTxHash,
    sweepExplorerUrl: o.sweepExplorerUrl,
    breakdown: o.breakdown,
    record: o.record,
  };
}

export async function GET(req: NextRequest) {
  const refused = await guard(req);
  if (refused) return refused;
  const store = getSweepRecoveryStore();
  const statusParam = (req.nextUrl.searchParams.get("status") || "all").toLowerCase();
  if (!["all", "pending", "recovered", "already_swept"].includes(statusParam)) {
    return NextResponse.json(
      {
        error: "status must be pending, recovered, already_swept, or all.",
        code: "invalid_status",
      },
      { status: 400 }
    );
  }
  const limitRaw = Number(req.nextUrl.searchParams.get("limit") || 100);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(Math.floor(limitRaw), 500))
    : 100;
  const all = await store.list({ limit: 500 });
  const counts = {
    pending: all.filter((r) => r.status === "pending").length,
    recovered: all.filter((r) => r.status === "recovered").length,
    already_swept: all.filter((r) => r.status === "already_swept").length,
    total: all.length,
  };
  const records = (
    statusParam === "all"
      ? all
      : all.filter((r) => r.status === (statusParam as SweepRecoveryStatus))
  ).slice(0, limit);
  return NextResponse.json({
    network: "stellar:testnet",
    ...storeMeta(),
    counts,
    records,
  });
}

export async function POST(req: NextRequest) {
  const refused = await guard(req);
  if (refused) return refused;
  const store = getSweepRecoveryStore();

  let body: Record<string, unknown>;
  try {
    const parsed = (await req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Body must be a JSON object.", code: "bad_json" },
      { status: 400 }
    );
  }

  try {
    const action = String(body.action || "").trim();
    switch (action) {
      case "retry": {
        const ref = String(body.settlementRef || "").trim().toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(ref)) {
          return NextResponse.json(
            {
              error: "settlementRef must be 64 hex characters (32 bytes).",
              code: "invalid_recovery_params",
            },
            { status: 400 }
          );
        }
        const existing = await store.get(ref);
        if (!existing) {
          return NextResponse.json(
            {
              error:
                "No recovery record for that settlementRef. Use action \"recover\" with explicit settlementRef/linkId/asset/amountAtomic for settlements that predate record persistence.",
              code: "recovery_record_not_found",
            },
            { status: 404 }
          );
        }
        const outcome = await retrySweepRecovery(store, existing, {
          origin: "admin_retry",
        });
        return NextResponse.json({ network: "stellar:testnet", ...storeMeta(), ...outcomeBody(outcome) });
      }
      case "retry_all": {
        const limitRaw = Number(body.limit ?? 5);
        const limit = Number.isFinite(limitRaw)
          ? Math.max(1, Math.min(Math.floor(limitRaw), 10))
          : 5;
        const outcomes = await retryPendingSweeps(store, { limit });
        return NextResponse.json({
          network: "stellar:testnet",
          ...storeMeta(),
          attempted: outcomes.length,
          recovered: outcomes.filter((o) => o.terminal).length,
          stillPending: outcomes.filter((o) => !o.terminal).length,
          outcomes: outcomes.map(outcomeBody),
        });
      }
      case "recover": {
        const params = parseSweepRecoveryParams(body);
        const outcome = await retrySweepRecovery(store, params, {
          origin: "admin_explicit",
        });
        return NextResponse.json({ network: "stellar:testnet", ...storeMeta(), ...outcomeBody(outcome) });
      }
      case "rescue": {
        const params = parseRescueParams(body);
        const outcome = await rescueMismatchedSettlement(store, params, {
          getLink: async (linkId) => {
            const data = await getRouterLinkById(linkId);
            const link = data.link as Record<string, unknown>;
            const w = Number(link.split_wallet_bps);
            const y = Number(link.split_yield_bps);
            const s = Number(link.split_spend_bps);
            return {
              asset: String(link.asset ?? ""),
              active: link.active !== false,
              splitBps: w + y + s === 10_000 ? { wallet: w, savings: y, spend: s } : undefined,
            };
          },
        });
        return NextResponse.json({ network: "stellar:testnet", ...storeMeta(), rescue: true, ...outcomeBody(outcome) });
      }
      case "record": {
        const params = parseSweepRecoveryParams(body);
        const { record, created } = await ensurePendingSweepRecord(store, params, {
          origin: "admin_explicit",
        });
        return NextResponse.json({
          network: "stellar:testnet",
          ...storeMeta(),
          created,
          record,
        });
      }
      default:
        return NextResponse.json(
          {
            error:
              "action must be \"retry\", \"retry_all\", \"recover\", \"record\", or \"rescue\". See docs/x402-mcp.md.",
            code: "invalid_action",
          },
          { status: 400 }
        );
    }
  } catch (err) {
    if (err instanceof SweepRecoveryValidationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 400 }
      );
    }
    if (err instanceof SweepRecoveryConflictError) {
      return NextResponse.json(
        { error: err.message, code: err.code, record: err.existing },
        { status: 409 }
      );
    }
    console.error(
      `[ngpay] admin sweep-recovery failed: ${
        err instanceof Error ? err.message.slice(0, 300) : "unknown error"
      }`
    );
    return NextResponse.json(
      { error: "Sweep recovery request failed; see server logs.", code: "recovery_failed" },
      { status: 500 }
    );
  }
}
