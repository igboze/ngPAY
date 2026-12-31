import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createPajStellarOfframpOrder,
  createPajStellarOnrampOrder,
  getPajNigerianBanks,
  getPajOrderStatus,
  getPajSnapshot,
} from "@/lib/orbit-service";
import { humanizeError } from "@/lib/human-errors";
import {
  PAJ_MAX_NGN_ONRAMP,
  PAJ_MAX_USDC_OFFRAMP,
  PAJ_MIN_NGN_ONRAMP,
  PAJ_MIN_USDC_OFFRAMP,
} from "@/lib/paj";
import {
  enforceRateLimit,
  envLimit,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const orderId = req.nextUrl.searchParams.get("orderId")?.trim();
    if (orderId) {
      const tx = await getPajOrderStatus(orderId);
      return NextResponse.json({ ok: true, transaction: tx });
    }

    const bankQuery = req.nextUrl.searchParams.get("bankQuery")?.trim();
    if (bankQuery !== undefined && req.nextUrl.searchParams.has("bankQuery")) {
      const res = await getPajNigerianBanks(bankQuery);
      return NextResponse.json({ ok: true, ...res });
    }

    const snapshot = await getPajSnapshot();
    return NextResponse.json({ ok: true, ...snapshot });
  } catch (err) {
    const human = humanizeError(err, { surface: "rails" });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 400 }
    );
  }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("onramp"),
    fiatAmountNgn: z.number().min(PAJ_MIN_NGN_ONRAMP).max(PAJ_MAX_NGN_ONRAMP),
    recipientStellar: z.string().min(56).max(56),
    externalUserId: z.string().max(120).optional(),
  }),
  z.object({
    action: z.literal("offramp"),
    amountUsdc: z.number().min(PAJ_MIN_USDC_OFFRAMP).max(PAJ_MAX_USDC_OFFRAMP),
    bankCode: z.string().min(2).max(20),
    bankName: z.string().max(100).optional(),
    accountNumber: z.string().regex(/^\d{10}$/, "10-digit NUBAN required"),
    narration: z.string().max(100).optional(),
    externalUserId: z.string().max(120).optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    // Order creation can move real money once Paj is live: global
    // limiter, fail-closed (bug M1).
    const limited = await enforceRateLimit({
      scope: "paj-order",
      key: requestClientKey(req),
      limit: envLimit("PAJ_ORDER_RATE_LIMIT_PER_MINUTE", 10),
      fail: "closed",
      hostname: requestHostname(req),
    });
    const refusal = rateLimitRefusal(limited);
    if (refusal) return refusal;
    const body = postSchema.parse(await req.json());
    const origin = (
      process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin
    ).replace(/\/$/, "");
    const webhookURL = `${origin}/api/paj/webhook`;

    if (body.action === "onramp") {
      const order = await createPajStellarOnrampOrder({
        fiatAmountNgn: body.fiatAmountNgn,
        recipientStellar: body.recipientStellar,
        webhookURL,
        externalUserId: body.externalUserId,
      });
      return NextResponse.json({ ok: true, order }, { status: 201 });
    }

    const order = await createPajStellarOfframpOrder({
      amountUsdc: body.amountUsdc,
      bankCode: body.bankCode,
      bankName: body.bankName,
      accountNumber: body.accountNumber,
      narration: body.narration,
      webhookURL,
      externalUserId: body.externalUserId,
    });
    return NextResponse.json({ ok: true, order }, { status: 201 });
  } catch (err) {
    const human = humanizeError(err, { surface: "rails" });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 400 }
    );
  }
}
