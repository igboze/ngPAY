import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import {
  createPajOfframp,
  createPajOnramp,
  getPajLiveRates,
  isPajConfigured,
} from "@/lib/paj";
import { getAppUrl } from "@/lib/telegram";
import { isVibedLiveMode } from "@/lib/vibed";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  const rates = await getPajLiveRates();

  if (!user) {
    return NextResponse.json({ orders: [], rates });
  }

  const orders = await prisma.pajRampOrder.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  return NextResponse.json({ orders, rates });
}

const createOrderSchema = z.discriminatedUnion("direction", [
  z.object({
    direction: z.literal("onramp"),
    purpose: z
      .enum(["wallet", "card_topup", "trade_with_naira"])
      .default("wallet"),
    ngnAmount: z.number().min(2000).max(50_000_000),
    pendingTradeMint: z.string().optional(),
    pendingTradeSym: z.string().optional(),
    targetCardId: z.string().optional(),
  }),
  z.object({
    direction: z.literal("offramp"),
    purpose: z.enum(["wallet", "profit_cashout"]).default("wallet"),
    usdcAmount: z.number().min(2).max(50_000),
    bankId: z.string().min(1),
    bankCode: z.string().optional(),
    bankName: z.string().optional(),
    accountNumber: z.string().regex(/^\d{10}$/, "10-digit Nigerian NUBAN required"),
    accountName: z.string().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in to use PAJ Cash." } },
        { status: 401 }
      );
    }

    const input = createOrderSchema.parse(await req.json());
    const rates = await getPajLiveRates();
    const webhookURL = `${getAppUrl()}/api/webhooks/paj`;

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    let sessionToken: string | null = null;
    if (dbUser?.pajSessionToken) {
      try {
        sessionToken = decryptSecret(dbUser.pajSessionToken);
      } catch {
        sessionToken = null;
      }
    }

    const canCallLivePaj =
      isPajConfigured() &&
      Boolean(sessionToken) &&
      sessionToken !== "paj_demo_session_token";

    // ON-RAMP: ₦ Bank Transfer -> Solana USDC
    if (input.direction === "onramp") {
      const recipientSol = user.solanaAddress;
      if (!recipientSol) {
        return NextResponse.json(
          {
            error: {
              code: "SOLANA_WALLET_REQUIRED",
              message: "Sign in with Privy to get your Solana wallet address first.",
            },
          },
          { status: 400 }
        );
      }

      if (canCallLivePaj && sessionToken) {
        const pajOrder = await createPajOnramp({
          fiatAmount: input.ngnAmount,
          recipientSolanaAddress: recipientSol,
          webhookURL,
          sessionToken,
        });

        const record = await prisma.pajRampOrder.create({
          data: {
            userId: user.id,
            direction: "onramp",
            purpose: input.purpose,
            ngnAmount: pajOrder.fiatAmount || input.ngnAmount,
            usdcAmount: pajOrder.amount,
            rate: pajOrder.rate || rates.onRampRate,
            pajOrderId: pajOrder.id,
            depositAccount: pajOrder.accountNumber,
            depositBank: pajOrder.bank,
            depositName: pajOrder.accountName,
            pendingTradeMint: input.pendingTradeMint || null,
            pendingTradeSym: input.pendingTradeSym || null,
            targetCardId: input.targetCardId || null,
            status: "INIT",
            isSimulated: false,
            rawResponse: JSON.parse(JSON.stringify(pajOrder)),
          },
        });

        return NextResponse.json({ order: record, live: true }, { status: 201 });
      }

      // If PAJ key is configured in production, require the user to complete PAJ OTP first
      if (isPajConfigured() && isVibedLiveMode()) {
        return NextResponse.json(
          {
            error: {
              code: "PAJ_SESSION_REQUIRED",
              message:
                "Complete your 1-time PAJ Cash OTP verification on the Fund → Naira tab first.",
            },
          },
          { status: 401 }
        );
      }

      // Sandbox / preview simulation order (for international judges & local testing before OTP)
      const estUsdc = Number((input.ngnAmount / rates.onRampRate).toFixed(2));
      const record = await prisma.pajRampOrder.create({
        data: {
          userId: user.id,
          direction: "onramp",
          purpose: input.purpose,
          ngnAmount: input.ngnAmount,
          usdcAmount: estUsdc,
          rate: rates.onRampRate,
          pajOrderId: `paj_sim_${crypto.randomBytes(5).toString("hex")}`,
          depositAccount: "9048217365",
          depositBank: "Wema Bank (PAJ Sandbox Virtual NUBAN)",
          depositName: "PAJ CASH / NGPAY SETTLEMENT",
          pendingTradeMint: input.pendingTradeMint || null,
          pendingTradeSym: input.pendingTradeSym || null,
          targetCardId: input.targetCardId || null,
          status: "INIT",
          isSimulated: true,
        },
      });
      return NextResponse.json({ order: record, live: false }, { status: 201 });
    }

    // OFF-RAMP: Solana USDC -> Nigerian Bank (NIBSS NIP)
    if (canCallLivePaj && sessionToken) {
      const pajOrder = await createPajOfframp({
        bankId: input.bankId,
        accountNumber: input.accountNumber,
        amountUsdc: input.usdcAmount,
        description:
          input.purpose === "profit_cashout"
            ? "ngPAY Trading Profit Payout"
            : "ngPAY USDC Off-Ramp",
        webhookURL,
        sessionToken,
      });

      const record = await prisma.pajRampOrder.create({
        data: {
          userId: user.id,
          direction: "offramp",
          purpose: input.purpose,
          ngnAmount: pajOrder.fiatAmount,
          usdcAmount: pajOrder.amount || input.usdcAmount,
          rate: pajOrder.rate || rates.offRampRate,
          pajOrderId: pajOrder.id,
          solDepositAddr: pajOrder.address,
          bankId: input.bankId,
          bankName: input.bankName || input.bankId,
          accountNumber: input.accountNumber,
          accountName: input.accountName || null,
          status: "INIT",
          isSimulated: false,
          rawResponse: JSON.parse(JSON.stringify(pajOrder)),
        },
      });

      return NextResponse.json({ order: record, live: true }, { status: 201 });
    }

    if (isPajConfigured() && isVibedLiveMode()) {
      return NextResponse.json(
        {
          error: {
            code: "PAJ_SESSION_REQUIRED",
            message:
              "Complete your 1-time PAJ Cash OTP verification on the Fund → Naira tab first.",
          },
        },
        { status: 401 }
      );
    }

    const estNgn = Math.round(input.usdcAmount * rates.offRampRate);
    const record = await prisma.pajRampOrder.create({
      data: {
        userId: user.id,
        direction: "offramp",
        purpose: input.purpose,
        ngnAmount: estNgn,
        usdcAmount: input.usdcAmount,
        rate: rates.offRampRate,
        pajOrderId: `paj_sim_${crypto.randomBytes(5).toString("hex")}`,
        solDepositAddr: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
        bankId: input.bankId,
        bankName: input.bankName || input.bankId,
        accountNumber: input.accountNumber,
        accountName: input.accountName || "NGPAY DEMO ACCOUNT HOLDER",
        status: "INIT",
        isSimulated: true,
      },
    });
    return NextResponse.json({ order: record, live: false }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "PAJ_ORDER_ERROR",
          message: err instanceof Error ? err.message : "Could not create PAJ order",
        },
      },
      { status: 400 }
    );
  }
}
