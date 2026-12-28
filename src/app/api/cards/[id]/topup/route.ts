import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  VibedApiError,
  createVibedPayment,
  isVibedConfigured,
  topupVibedCard,
} from "@/lib/vibed";

const topupSchema = z.object({
  amountUsd: z.number().min(5).max(100000),
  mode: z.enum(["self_pay", "balance"]).default("self_pay"),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in required." } },
        { status: 401 }
      );
    }

    const { id } = await context.params;
    const body = topupSchema.parse(await req.json());

    const record = await prisma.cardRecord.findFirst({
      where: {
        userId: user.id,
        OR: [{ id }, { vibedCardId: id }],
      },
    });
    if (!record) {
      return NextResponse.json(
        { error: { code: "CARD_NOT_FOUND", message: "Virtual card not found." } },
        { status: 404 }
      );
    }

    const minUsd =
      record.type === "online" ? 5 : record.activationPending ? 10 : 9;
    if (body.amountUsd < minUsd) {
      return NextResponse.json(
        {
          error: {
            code: "BAD_AMOUNT",
            message: `Minimum top-up for this virtual card is $${minUsd} USD.`,
          },
        },
        { status: 400 }
      );
    }

    const idempotencyKey =
      req.headers.get("idempotency-key") || `ngpay-topup-${crypto.randomUUID()}`;

    if (!isVibedConfigured() || record.vibedCardId.startsWith("pp_demo_")) {
      const fee =
        record.type === "online"
          ? Number((body.amountUsd * 0.038 + 0.1).toFixed(2))
          : Number((body.amountUsd * 0.03).toFixed(2));
      const payAmount = Number((body.amountUsd + fee).toFixed(2));
      return NextResponse.json({
        mode: "local_preview",
        payment: {
          id: `pay_demo_${crypto.randomBytes(4).toString("hex")}`,
          status: "waiting",
          purpose: "topup",
          card_id: record.vibedCardId,
          amount_usd: body.amountUsd,
          fee_usd: Number((body.amountUsd * 0.015).toFixed(2)),
          pay_amount: payAmount,
          pay_currency: "USDC",
          pay_network: "solana",
          pay_address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
          checkout_url: "https://vibed.cards/developers/docs#sandbox",
          solana_pay_url: `solana:9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM?amount=${payAmount}&spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`,
        },
      });
    }

    if (body.mode === "self_pay") {
      const payment = await createVibedPayment(
        {
          type: "topup",
          card_id: record.vibedCardId,
          amount_usd: body.amountUsd,
          client_ref: user.id,
        },
        idempotencyKey
      );
      return NextResponse.json({ mode: "self_pay", payment });
    }

    const result = await topupVibedCard(
      record.vibedCardId,
      body.amountUsd,
      idempotencyKey
    );
    return NextResponse.json({ mode: "balance", topup: result });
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
          code: "BAD_REQUEST",
          message: err instanceof Error ? err.message : "Top-up failed",
        },
      },
      { status: 400 }
    );
  }
}
