import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getSep24Snapshot,
  startDemoSep24Session,
} from "@/lib/orbit-service";
import {
  completeSep10AndStartSep24,
  fetchSep10Challenge,
} from "@/lib/sep24";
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

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const domain = req.nextUrl.searchParams.get("domain")?.trim() || undefined;
  const data = await getSep24Snapshot(domain);
  return NextResponse.json(data);
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("sep10_challenge"),
    domain: z.string().optional(),
    account: z.string().startsWith("G"),
  }),
  z.object({
    action: z.literal("start_interactive"),
    domain: z.string().optional(),
    signedChallengeXdr: z.string().min(20),
    kind: z.enum(["deposit", "withdraw"]),
    assetCode: z.string().min(2).max(12),
    account: z.string().startsWith("G").optional(),
    amount: z.string().optional(),
  }),
  z.object({
    action: z.literal("demo_interactive"),
    domain: z.string().optional(),
    kind: z.enum(["deposit", "withdraw"]).default("deposit"),
    assetCode: z.string().min(2).max(12).default("SRT"),
    amount: z.string().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = postSchema.parse(await req.json());

    if (body.action === "sep10_challenge") {
      const challenge = await fetchSep10Challenge({
        domain: body.domain,
        account: body.account,
      });
      return NextResponse.json({ ok: true, ...challenge });
    }

    if (body.action === "start_interactive") {
      const session = await completeSep10AndStartSep24({
        domain: body.domain,
        signedChallengeXdr: body.signedChallengeXdr,
        kind: body.kind,
        assetCode: body.assetCode,
        account: body.account,
        amount: body.amount,
      });
      return NextResponse.json({ ok: true, ...session });
    }

    if (!STELLAR_CONFIG.isTestnet) {
      return NextResponse.json(
        {
          code: "DEMO_MAINNET_REFUSED",
          error: "The practice cash-in/out demo only runs on Stellar Testnet.",
          nextStep: "No funds moved.",
        },
        { status: 503 }
      );
    }
    if (isCrossSiteBrowserRequest(req)) return crossSiteRefusal();
    const limited = await enforceRateLimit({
      scope: "demo-sep24",
      key: requestClientKey(req),
      limit: envLimit("DEMO_SEP24_RATE_LIMIT_PER_MINUTE", 5),
      fail: "closed",
      hostname: requestHostname(req),
    });
    const refusal = rateLimitRefusal(limited);
    if (refusal) return refusal;
    const demo = await startDemoSep24Session({
      domain: body.domain,
      kind: body.kind,
      assetCode: body.assetCode,
      amount: body.amount,
    });
    return NextResponse.json({ ok: true, ...demo });
  } catch (err) {
    const human = humanizeError(err, { surface: "rails" });
    return NextResponse.json(
      {
        code: human.code,
        error: human.message,
        nextStep: human.nextStep,
      },
      { status: 400 }
    );
  }
}
