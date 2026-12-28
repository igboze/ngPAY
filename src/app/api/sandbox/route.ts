import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  VibedApiError,
  isVibedConfigured,
  isVibedLiveMode,
  sandboxActivateVibedCard,
  sandboxPayVibedPayment,
  sandboxResetVibed,
  sandboxSimulateVibedTransaction,
} from "@/lib/vibed";
import { pushTelegramAlert } from "@/lib/telegram";

const sandboxSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pay_payment"), paymentId: z.string().min(3) }),
  z.object({ action: z.literal("activate_card"), cardId: z.string().min(3) }),
  z.object({
    action: z.literal("simulate_tx"),
    cardId: z.string().min(3),
    amountUsd: z.number().min(1).max(10000),
    merchant: z.string().min(1).max(60),
    outcome: z.enum(["approved", "declined"]).default("approved"),
  }),
  z.object({ action: z.literal("reset_vibed") }),
  z.object({ action: z.literal("simulate_paj_complete"), orderId: z.string().min(3) }),
  z.object({ action: z.literal("simulate_bridge_complete"), intentId: z.string().min(3) }),
]);

export async function POST(req: NextRequest) {
  if (isVibedLiveMode()) {
    return NextResponse.json(
      {
        error: {
          code: "SANDBOX_DISABLED",
          message: "Sandbox simulation is disabled while running on a live Vibed key.",
        },
      },
      { status: 403 }
    );
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in required." } },
        { status: 401 }
      );
    }

    const body = sandboxSchema.parse(await req.json());

    if (body.action === "pay_payment") {
      if (isVibedConfigured()) {
        const res = await sandboxPayVibedPayment(body.paymentId);
        return NextResponse.json({ ok: true, result: res });
      }
      await prisma.paymentLink
        .updateMany({
          where: { vibedPaymentId: body.paymentId },
          data: { status: "completed" },
        })
        .catch(() => {});
      return NextResponse.json({ ok: true, simulated: true });
    }

    if (body.action === "activate_card") {
      if (isVibedConfigured() && !body.cardId.startsWith("pp_demo_")) {
        await sandboxActivateVibedCard(body.cardId);
      }
      await prisma.cardRecord
        .updateMany({
          where: {
            userId: user.id,
            OR: [{ id: body.cardId }, { vibedCardId: body.cardId }],
          },
          data: { activationPending: false, status: "active" },
        })
        .catch(() => {});
      return NextResponse.json({ ok: true, activated: true });
    }

    if (body.action === "simulate_tx") {
      let res: unknown = { simulated: true };
      if (isVibedConfigured() && !body.cardId.startsWith("pp_demo_")) {
        res = await sandboxSimulateVibedTransaction(body.cardId, {
          amount_usd: body.amountUsd,
          merchant: body.merchant,
          outcome: body.outcome,
        });
      }
      await pushTelegramAlert(
        user.id,
        body.outcome === "declined"
          ? `❌ *[Sandbox] Virtual Card Declined*\nMerchant: *${body.merchant}*\nAmount: $${body.amountUsd.toFixed(2)}`
          : `✅ *[Sandbox] Virtual Card Purchase*\nMerchant: *${body.merchant}*\nAmount: $${body.amountUsd.toFixed(2)}`,
        body.cardId
      );
      return NextResponse.json({ ok: true, result: res });
    }

    if (body.action === "reset_vibed") {
      if (isVibedConfigured()) {
        const res = await sandboxResetVibed();
        return NextResponse.json({ ok: true, result: res });
      }
      return NextResponse.json({ ok: true, simulated: true });
    }

    if (body.action === "simulate_paj_complete") {
      const updated = await prisma.pajRampOrder.update({
        where: { id: body.orderId },
        data: { status: "COMPLETED", isSimulated: true },
      });
      return NextResponse.json({ ok: true, order: updated });
    }

    if (body.action === "simulate_bridge_complete") {
      const updated = await prisma.bridgeIntent.update({
        where: { id: body.intentId },
        data: { status: "SUCCESS", isSimulated: true },
      });
      return NextResponse.json({ ok: true, intent: updated });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof VibedApiError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status: err.status }
      );
    }
    return NextResponse.json(
      {
        error: {
          code: "SANDBOX_ERROR",
          message: err instanceof Error ? err.message : "Sandbox action failed",
        },
      },
      { status: 400 }
    );
  }
}
