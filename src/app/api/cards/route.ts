import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  VibedApiError,
  createVibedPayment,
  getVibedBalance,
  getVibedCard,
  isVibedConfigured,
  isVibedLiveMode,
  issueVibedCard,
  topupVibedCard,
} from "@/lib/vibed";
import { pushTelegramAlert } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in to view virtual cards." } },
        { status: 401 }
      );
    }

    const dbCards = await prisma.cardRecord.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });

    const vibedReady = isVibedConfigured();
    let apiBalanceUsd: number | null = null;

    if (vibedReady) {
      try {
        const bal = await getVibedBalance();
        apiBalanceUsd = bal.balance_usd;
      } catch {
        // Ignore if balance unavailable
      }
    }

    // Hydrate live balances & activation status from Vibed when configured
    const cards = await Promise.all(
      dbCards.map(async (c) => {
        if (!vibedReady || c.vibedCardId.startsWith("pp_demo_")) {
          return {
            ...c,
            balance_usd: c.activationPending ? null : 42.5,
            expiry: c.activationPending ? null : "12/29",
            wallet_method: c.type === "standard" ? "link" : "none",
          };
        }

        try {
          const live = await getVibedCard(c.vibedCardId, false);
          // Sync any status/last4/activation updates back to DB
          if (
            live.status !== c.status ||
            (live.last4 && live.last4 !== c.last4) ||
            Boolean(live.activation_pending) !== c.activationPending ||
            Boolean(live.frozen) !== c.frozen
          ) {
            await prisma.cardRecord
              .update({
                where: { id: c.id },
                data: {
                  status: live.status || c.status,
                  last4: live.last4 || c.last4,
                  activationPending: Boolean(live.activation_pending),
                  frozen: Boolean(live.frozen),
                },
              })
              .catch(() => {});
          }
          return {
            ...c,
            status: live.status || c.status,
            last4: live.last4 || c.last4,
            expiry: live.expiry ?? null,
            balance_usd: live.balance_usd ?? null,
            balance_as_of: live.balance_as_of ?? null,
            frozen: Boolean(live.frozen),
            activationPending: Boolean(live.activation_pending),
            wallet_method: live.wallet_method || (c.type === "standard" ? "link" : "none"),
          };
        } catch {
          return {
            ...c,
            balance_usd: null,
            expiry: null,
            wallet_method: c.type === "standard" ? "link" : "none",
          };
        }
      })
    );

    return NextResponse.json({
      cards,
      apiBalanceUsd,
      vibedConfigured: vibedReady,
      livemode: isVibedLiveMode(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL",
          message: err instanceof Error ? err.message : "Failed to load virtual cards",
        },
      },
      { status: 500 }
    );
  }
}

const createCardSchema = z.object({
  type: z.enum(["online", "standard"]).default("online"),
  label: z.string().min(1).max(50).default("ngPAY Virtual Card"),
  categoryTag: z
    .enum(["personal", "ai_dev", "ads", "shopping", "group"])
    .default("personal"),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  initialTopupUsd: z.number().min(5).max(10000).optional(),
  fundingMode: z.enum(["balance", "self_pay"]).default("self_pay"),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in to issue a virtual card." } },
        { status: 401 }
      );
    }

    const input = createCardSchema.parse(await req.json());

    if (input.type === "standard" && !input.phone?.trim()) {
      return NextResponse.json(
        {
          error: {
            code: "PHONE_REQUIRED",
            message:
              "Tap-to-Pay (Apple Pay / Google Pay) virtual cards require an international mobile number (e.g. +2348012345678).",
          },
        },
        { status: 400 }
      );
    }

    const minFirstTopup = input.type === "standard" ? 10 : 5;
    const topupAmount = Math.max(input.initialTopupUsd ?? minFirstTopup, minFirstTopup);
    const idempotencyKey =
      req.headers.get("idempotency-key") || `ngpay-card-${crypto.randomUUID()}`;

    // Local preview mode when VIBED_API_KEY is not yet configured in .env
    if (!isVibedConfigured()) {
      const demoId = `pp_demo_${crypto.randomBytes(4).toString("hex")}`;
      const record = await prisma.cardRecord.create({
        data: {
          vibedCardId: demoId,
          userId: user.id,
          type: input.type,
          label: input.label,
          categoryTag: input.categoryTag,
          status: "active",
          last4: String(Math.floor(1000 + Math.random() * 9000)),
          frozen: false,
          activationPending: input.type === "standard",
          livemode: false,
        },
      });
      return NextResponse.json(
        {
          mode: "local_preview",
          card: {
            ...record,
            balance_usd: topupAmount,
            expiry: "12/29",
            wallet_method: input.type === "standard" ? "link" : "none",
          },
          message:
            "Created in Local Preview mode. Add your Vibed vbd_test_ or vbd_live_ key in .env to call live Vibed Cards API.",
        },
        { status: 201 }
      );
    }

    // Mode A: Customer Self-Pay via POST /api/v1/payments (no prepaid balance required, earns your 0-3% partner fee!)
    if (input.fundingMode === "self_pay") {
      const payment = await createVibedPayment(
        {
          type: "card",
          card_type: input.type,
          amount_usd: topupAmount,
          client_ref: user.id,
          email: input.email || user.email || undefined,
          name: input.label,
          ...(input.type === "standard" && input.phone
            ? { phone: input.phone.trim() }
            : {}),
        },
        idempotencyKey
      );

      return NextResponse.json(
        {
          mode: "self_pay",
          payment,
          livemode: isVibedLiveMode(),
        },
        { status: 201 }
      );
    }

    // Mode B: Direct API issuance from prepaid USDC balance (ideal for Sandbox demos & instant balance issuance)
    const issued = await issueVibedCard({
      type: input.type,
      client_ref: user.id,
      email: input.email || user.email || undefined,
      name: input.label,
      ...(input.type === "standard" && input.phone
        ? { phone: input.phone.trim() }
        : {}),
      idempotencyKey,
    });

    let topupResult = null;
    if (input.initialTopupUsd && issued.card?.id) {
      try {
        topupResult = await topupVibedCard(
          issued.card.id,
          topupAmount,
          `${idempotencyKey}-topup`
        );
      } catch {
        // Card still issued; user can retry topup cleanly
      }
    }

    const record = await prisma.cardRecord.create({
      data: {
        vibedCardId: issued.card.id,
        userId: user.id,
        type: input.type,
        label: input.label,
        categoryTag: input.categoryTag,
        status: issued.card.status || "active",
        last4: issued.card.last4 || null,
        frozen: false,
        activationPending: input.type === "standard",
        livemode: isVibedLiveMode(),
      },
    });

    await pushTelegramAlert(
      user.id,
      `💳 *New ngPAY Virtual Card Issued!*\n\nLabel: *${record.label}* (${record.type})\nStatus: ${
        record.activationPending
          ? "Switching on after first top-up…"
          : "Active & ready to pay"
      }`
    );

    return NextResponse.json(
      {
        mode: "balance",
        card: {
          ...record,
          balance_usd: topupResult ? topupAmount : 0,
          wallet_method: issued.card.wallet_method || (input.type === "standard" ? "link" : "none"),
        },
        charged_usd: issued.charged_usd,
        balance_usd: issued.balance_usd,
        topup: topupResult,
        livemode: isVibedLiveMode(),
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof VibedApiError) {
      return NextResponse.json(
        {
          error: {
            code: err.code,
            message: err.message,
            retryAfter: err.retryAfter,
          },
        },
        { status: err.status }
      );
    }
    return NextResponse.json(
      {
        error: {
          code: "BAD_REQUEST",
          message: err instanceof Error ? err.message : "Could not issue virtual card",
        },
      },
      { status: 400 }
    );
  }
}
