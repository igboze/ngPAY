import { NextRequest, NextResponse } from "next/server";
import {
  getJudgeDemoLink,
  JUDGE_DEMO_MAX_AMOUNT_XLM,
  runJudgeDemoSplit,
} from "@/lib/orbit-service";
import {
  enforceRateLimit,
  envLimit,
  isCrossSiteBrowserRequest,
  crossSiteRefusal,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";
import { humanizeError } from "@/lib/human-errors";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "@/lib/stellar-config";

/**
 * Judge demo — one click, one REAL `deposit_muxed` split on Stellar Testnet.
 *
 * No wallet, no keys, no sign-up: the server generates an ephemeral payer
 * keypair per run, funds it via Friendbot, and pays the seeded Orbit Link
 * (JUDGE_DEMO_LINK_ID, default 1001) a small capped amount of test XLM.
 * The link rule is read on-chain first and the run refuses if the link is
 * inactive or registered with a non-XLM-SAC asset. "Executed" is returned
 * only after the RPC confirms the transaction SUCCESS.
 *
 * Env (all optional, server-only except where noted):
 * - JUDGE_DEMO_LINK_ID            seeded link to pay (default "1001")
 * - JUDGE_DEMO_AMOUNT_XLM         test XLM per run (default 10, hard cap 25)
 * - JUDGE_DEMO_RATE_LIMIT_PER_MINUTE  per-IP runs/minute (default 3)
 *
 * Testnet-only: mainnet configuration is refused before anything else.
 * Rate limiting is global via the AgentStoreDO/KV limiter
 * (src/lib/rate-limit.ts, bug M1): per-IP plus a global bucket bounding
 * Friendbot load, fail-closed if no durable backend is bound. Cross-site
 * browser calls are refused; same-origin UI and curl still work.
 */

export const dynamic = "force-dynamic";

function demoLinkId(): string {
  const raw = (process.env.JUDGE_DEMO_LINK_ID || "1001").trim();
  return /^\d+$/.test(raw) ? raw : "1001";
}

function demoAmountXlm(): number {
  const n = Number(process.env.JUDGE_DEMO_AMOUNT_XLM);
  if (!Number.isFinite(n) || n <= 0) return 10;
  return Math.min(n, JUDGE_DEMO_MAX_AMOUNT_XLM);
}

function perIpLimitPerMinute(): number {
  const n = Number(process.env.JUDGE_DEMO_RATE_LIMIT_PER_MINUTE);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 3;
}

async function checkRateLimit(req: NextRequest) {
  const hostname = requestHostname(req);
  const perIp = await enforceRateLimit({
    scope: "judge-demo",
    key: requestClientKey(req),
    limit: perIpLimitPerMinute(),
    fail: "closed",
    hostname,
  });
  if (!perIp.allowed) return perIp;
  return enforceRateLimit({
    scope: "judge-demo-global",
    key: "global",
    limit: envLimit("JUDGE_DEMO_GLOBAL_RATE_LIMIT_PER_MINUTE", 10),
    fail: "closed",
    hostname,
  });
}

function mainnetRefused(): NextResponse | null {
  if (STELLAR_CONFIG.isTestnet) return null;
  return NextResponse.json(
    {
      ok: false,
      executed: false,
      code: "JUDGE_MAINNET_REFUSED",
      error: "The judge demo is Stellar Testnet-only.",
      nextStep:
        "This deployment is configured for mainnet, so the demo refuses to run. No funds moved.",
    },
    { status: 503 }
  );
}

/** Readiness + the seeded link's on-chain rule. Moves no funds. */
export async function GET() {
  const refused = mainnetRefused();
  if (refused) return refused;
  try {
    const link = await getJudgeDemoLink(demoLinkId());
    return NextResponse.json({
      ok: true,
      network: "stellar:testnet",
      testnet: true,
      amountXlm: demoAmountXlm(),
      maxAmountXlm: JUDGE_DEMO_MAX_AMOUNT_XLM,
      link,
      ready: link.active && link.assetIsXlmSac,
      note: link.assetIsXlmSac
        ? "Seeded link verified on-chain: active, asset is the native XLM SAC."
        : "Seeded link asset is not the native XLM SAC — the demo will refuse. Point JUDGE_DEMO_LINK_ID at an XLM-SAC link.",
    });
  } catch (err) {
    const human = humanizeError(err, { surface: "checkout" });
    return NextResponse.json(
      {
        ok: false,
        executed: false,
        code: human.code,
        error: "Couldn't read the seeded demo link from Stellar Testnet.",
        nextStep: human.nextStep,
      },
      { status: 502 }
    );
  }
}

/** Run the split. Body is ignored — amount and link are server-configured. */
export async function POST(req: NextRequest) {
  const refused = mainnetRefused();
  if (refused) return refused;

  if (isCrossSiteBrowserRequest(req)) return crossSiteRefusal();
  const limited = await checkRateLimit(req);
  const refusal = rateLimitRefusal(limited, {
    ok: false,
    executed: false,
    code: limited.status === 503 ? "RATE_LIMITER_UNAVAILABLE" : "RATE_LIMITED",
    error:
      limited.status === 503
        ? "The demo is briefly unavailable while we check request limits."
        : "Too many demo runs from here in the last minute.",
    nextStep: `Wait ${limited.retryAfterSeconds}s and try again — each run is a real Testnet transaction.`,
  });
  if (refusal) return refusal;

  try {
    const result = await runJudgeDemoSplit({
      linkId: demoLinkId(),
      amountXlm: demoAmountXlm(),
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    // Submitted but unconfirmed/failed: surface the hash + explorer link,
    // and explicitly do NOT claim the split executed.
    const txMatch = /^JUDGE_TX_(UNCONFIRMED|FAILED):([0-9a-fA-F]{64}):/.exec(
      message
    );
    if (txMatch) {
      const [, kind, hash] = txMatch;
      return NextResponse.json(
        {
          ok: false,
          executed: false,
          code: `JUDGE_TX_${kind}`,
          error:
            kind === "UNCONFIRMED"
              ? "The demo payment was submitted but Stellar Testnet hasn't confirmed it yet, so we won't claim the split executed."
              : "The demo payment transaction failed on Stellar Testnet. No split executed.",
          nextStep:
            kind === "UNCONFIRMED"
              ? "Open the transaction on the explorer to check its final status before re-running."
              : "Wait a moment and run the demo again.",
          tx: { hash, explorerUrl: stellarExpertTxUrl(hash), confirmed: false },
        },
        { status: kind === "UNCONFIRMED" ? 202 : 502 }
      );
    }

    if (message.startsWith("JUDGE_LINK_ASSET_MISMATCH")) {
      return NextResponse.json(
        {
          ok: false,
          executed: false,
          code: "JUDGE_LINK_ASSET_MISMATCH",
          error:
            "The seeded demo link isn't registered for test XLM, so the demo payer can't pay it.",
          nextStep:
            "Operator: point JUDGE_DEMO_LINK_ID at an active link whose asset is the native XLM SAC, then redeploy. No funds moved.",
        },
        { status: 503 }
      );
    }
    if (message.startsWith("JUDGE_LINK_INACTIVE")) {
      return NextResponse.json(
        {
          ok: false,
          executed: false,
          code: "JUDGE_LINK_INACTIVE",
          error: "The seeded demo link is currently paused on-chain.",
          nextStep:
            "Operator: reactivate the link or point JUDGE_DEMO_LINK_ID at an active XLM-SAC link. No funds moved.",
        },
        { status: 503 }
      );
    }
    if (message.startsWith("JUDGE_MAINNET_REFUSED")) {
      return mainnetRefused()!;
    }

    const human = humanizeError(err, { surface: "checkout" });
    return NextResponse.json(
      {
        ok: false,
        executed: false,
        code: human.code,
        error: human.message,
        nextStep: human.nextStep,
      },
      { status: human.code === "FAUCET_BUSY" ? 503 : 502 }
    );
  }
}
