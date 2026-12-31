import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import {
  encodeOrDecodeMuxed,
  getRouterLinkById,
  getRouterState,
  runRouterDemoPayExistingLink,
  runRouterDemoSplit,
} from "@/lib/orbit-service";
import { humanizeError } from "@/lib/human-errors";
import { STELLAR_CONFIG } from "@/lib/stellar-config";
import {
  crossSiteRefusal,
  enforceRateLimit,
  envLimit,
  isCrossSiteBrowserRequest,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";

/**
 * Practice-money demo caps (bug M2): the server payer spends free
 * Testnet XLM, so amounts stay demo-sized — 25 test XLM, the same cap
 * as the judge demo — with global per-IP + global rate limits,
 * same-origin browser checks, and a hard testnet-only guard.
 */
const DEMO_MAX_XLM = 25;

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // Public read: degrade to a local limiter if the global one errors.
  const rl = await enforceRateLimit({
    scope: "router-read",
    key: requestClientKey(req),
    limit: envLimit("ROUTER_READ_RATE_LIMIT_PER_MINUTE", 120),
    fail: "open",
    hostname: requestHostname(req),
  });
  const refusal = rateLimitRefusal(rl);
  if (refusal) return refusal;
  const linkIdParam = req.nextUrl.searchParams.get("linkId");
  const ownerParam = req.nextUrl.searchParams.get("owner") || undefined;

  try {
    if (linkIdParam) {
      if (!/^\d+$/.test(linkIdParam.trim())) {
        return NextResponse.json(
          {
            code: "LINK_NOT_FOUND",
            error: "This invoice link doesn't exist.",
            nextStep: "Check the link, or contact the person who sent it.",
          },
          { status: 404 }
        );
      }
      const data = await getRouterLinkById(linkIdParam.trim());
      return NextResponse.json(data);
    }
    const state = await getRouterState({ owner: ownerParam });
    return NextResponse.json(state);
  } catch (err) {
    const human = humanizeError(err, {
      surface: linkIdParam ? "checkout" : "links",
      linkId: linkIdParam || undefined,
    });
    const status = human.code === "LINK_NOT_FOUND" ? 404 : 500;
    return NextResponse.json(
      {
        code: human.code,
        error: human.message,
        nextStep: human.nextStep,
      },
      { status }
    );
  }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("encode_muxed"),
    contractId: z.string().min(56).optional(),
    muxedId: z.union([z.string(), z.number()]),
  }),
  z.object({
    action: z.literal("decode_muxed"),
    wAddress: z.string().min(56),
  }),
  z.object({
    action: z.literal("demo_register_and_deposit"),
    title: z.string().min(2).max(60).default("Sample Payment Link"),
    mode: z
      .enum(["PayForMe", "FreelancerInvoice", "GroupPool"])
      .default("FreelancerInvoice"),
    depositXlm: z.number().positive().default(10),
    splitWalletBps: z.number().min(0).max(10000).default(6000),
    splitYieldBps: z.number().min(0).max(10000).default(2500),
    splitSpendBps: z.number().min(0).max(10000).default(1500),
  }),
  z.object({
    action: z.literal("demo_pay_link"),
    linkId: z.union([z.string(), z.number()]),
    amountXlm: z.number().positive().default(10),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = postSchema.parse(await req.json());

    const isDemo =
      body.action === "demo_pay_link" || body.action === "demo_register_and_deposit";
    if (isDemo) {
      if (!STELLAR_CONFIG.isTestnet) {
        return NextResponse.json(
          {
            code: "DEMO_MAINNET_REFUSED",
            error: "Practice payments only run on Stellar Testnet with free practice money.",
            nextStep: "This deployment is configured for mainnet, so the demo refuses to run. No funds moved.",
          },
          { status: 503 }
        );
      }
      if (isCrossSiteBrowserRequest(req)) return crossSiteRefusal();
      const amount =
        body.action === "demo_pay_link" ? body.amountXlm : body.depositXlm;
      if (!Number.isFinite(amount) || amount <= 0 || amount > DEMO_MAX_XLM) {
        return NextResponse.json(
          {
            code: "DEMO_AMOUNT_TOO_LARGE",
            error: `Practice payments are capped at ${DEMO_MAX_XLM} test XLM so the free demo stays available for everyone.`,
            nextStep: `Try ${DEMO_MAX_XLM} test XLM or less, or pay with your own wallet for the full amount. No funds moved.`,
          },
          { status: 400 }
        );
      }
      // Global limiter, fail-closed (server payer / Friendbot load).
      const hostname = requestHostname(req);
      let limited = await enforceRateLimit({
        scope: `demo-${body.action}`,
        key: requestClientKey(req),
        limit: envLimit("DEMO_RATE_LIMIT_PER_MINUTE", 3),
        fail: "closed",
        hostname,
      });
      if (limited.allowed) {
        limited = await enforceRateLimit({
          scope: "demo-global",
          key: "global",
          limit: envLimit("DEMO_GLOBAL_RATE_LIMIT_PER_MINUTE", 10),
          fail: "closed",
          hostname,
        });
      }
      const refusal = rateLimitRefusal(limited, {
        code: limited.status === 503 ? "RATE_LIMITER_UNAVAILABLE" : "RATE_LIMITED",
        error:
          limited.status === 503
            ? "Practice payments are briefly unavailable while we check request limits."
            : "Too many practice payments from here in the last minute.",
        nextStep: `Wait ${limited.retryAfterSeconds}s and try again. No funds moved.`,
      });
      if (refusal) return refusal;
    } else {
      const rl = await enforceRateLimit({
        scope: "router-encode",
        key: requestClientKey(req),
        limit: envLimit("ROUTER_ENCODE_RATE_LIMIT_PER_MINUTE", 60),
        fail: "open",
        hostname: requestHostname(req),
      });
      const refusal = rateLimitRefusal(rl);
      if (refusal) return refusal;
    }

    if (body.action === "encode_muxed") {
      const encoded = encodeOrDecodeMuxed("encode", {
        contractId: body.contractId,
        muxedId: body.muxedId,
      });
      const qrDataUrl = await QRCode.toDataURL(encoded.wAddress, {
        width: 220,
        margin: 2,
      });
      return NextResponse.json({ ...encoded, qrDataUrl });
    }

    if (body.action === "decode_muxed") {
      const decoded = encodeOrDecodeMuxed("decode", {
        wAddress: body.wAddress,
      });
      return NextResponse.json(decoded);
    }

    if (body.action === "demo_pay_link") {
      const result = await runRouterDemoPayExistingLink({
        linkId: String(body.linkId),
        amountXlm: body.amountXlm,
      });
      return NextResponse.json(result);
    }

    const result = await runRouterDemoSplit({
      title: body.title,
      mode: body.mode,
      depositXlm: body.depositXlm,
      splitWalletBps: body.splitWalletBps,
      splitYieldBps: body.splitYieldBps,
      splitSpendBps: body.splitSpendBps,
    });
    return NextResponse.json(result);
  } catch (err) {
    const human = humanizeError(err, { surface: "links" });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 400 }
    );
  }
}
