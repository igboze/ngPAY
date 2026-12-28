import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  createExactOutputSolanaUsdcQuote,
  getNearIntentStatus,
} from "@/lib/near-intents";
import {
  createVibedPayment,
  isVibedConfigured,
} from "@/lib/vibed";

export const dynamic = "force-dynamic";

const quoteSchema = z.object({
  originAsset: z.string().min(3),
  originChain: z.string().min(2),
  originSymbol: z.string().min(1),
  refundAddress: z.string().min(6),
  dry: z.boolean().default(false),
  // Target can be a Vibed card (new or topup), a paymentLinkId, or direct Solana wallet
  targetMode: z.enum(["wallet", "card_topup", "new_card", "payment_link"]).default("wallet"),
  amountUsd: z.number().min(5).max(50000),
  cardId: z.string().optional(),
  cardType: z.enum(["online", "standard"]).optional(),
  phone: z.string().optional(),
  cardLabel: z.string().optional(),
  paymentLinkId: z.string().optional(),
  destinationAddress: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    const input = quoteSchema.parse(await req.json());

    let destinationSolanaAddress =
      input.destinationAddress || user?.solanaAddress || "";
    let exactOutUsdc = input.amountUsd;
    let vibedPayment = null;

    // If funding a virtual card directly, create Vibed POST /payments to get the exact Solana USDC pay_address + pay_amount
    if (
      (input.targetMode === "card_topup" || input.targetMode === "new_card") &&
      !input.dry
    ) {
      if (!user) {
        return NextResponse.json(
          { error: { code: "UNAUTHORIZED", message: "Sign in to fund a virtual card." } },
          { status: 401 }
        );
      }

      if (isVibedConfigured()) {
        vibedPayment = await createVibedPayment({
          type: input.targetMode === "new_card" ? "card" : "topup",
          amount_usd: input.amountUsd,
          card_id: input.cardId,
          card_type: input.cardType || "online",
          client_ref: user.id,
          email: user.email || undefined,
          name: input.cardLabel || "ngPAY Virtual Card",
          ...(input.cardType === "standard" && input.phone
            ? { phone: input.phone }
            : {}),
        });
        destinationSolanaAddress = vibedPayment.pay_address;
        exactOutUsdc = vibedPayment.pay_amount;
      } else {
        // Estimate Vibed total when in local preview mode
        exactOutUsdc = Number((input.amountUsd * 1.038 + 0.1).toFixed(2));
        destinationSolanaAddress =
          destinationSolanaAddress ||
          "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
      }
    } else if (input.targetMode === "payment_link" && input.paymentLinkId) {
      const link = await prisma.paymentLink.findUnique({
        where: { id: input.paymentLinkId },
      });
      if (link?.payAddress && link.payAmount) {
        destinationSolanaAddress = link.payAddress;
        exactOutUsdc = link.payAmount;
      }
    }

    if (!destinationSolanaAddress) {
      return NextResponse.json(
        {
          error: {
            code: "DESTINATION_REQUIRED",
            message: "Connect a Solana wallet or select a virtual card first.",
          },
        },
        { status: 400 }
      );
    }

    const nearQuote = await createExactOutputSolanaUsdcQuote({
      originAsset: input.originAsset,
      exactOutUsdc,
      recipientSolanaAddress: destinationSolanaAddress,
      refundAddress: input.refundAddress,
      dry: input.dry,
    });

    let qrDataUrl: string | null = null;
    let intentRecord = null;

    if (!input.dry && nearQuote.quote.depositAddress) {
      qrDataUrl = await QRCode.toDataURL(nearQuote.quote.depositAddress, {
        width: 240,
        margin: 2,
      });

      intentRecord = await prisma.bridgeIntent.create({
        data: {
          userId: user?.id || null,
          paymentLinkId: input.paymentLinkId || null,
          vibedPaymentId: vibedPayment?.id || null,
          originChain: input.originChain,
          originAsset: input.originAsset,
          originSymbol: input.originSymbol,
          originAmount: nearQuote.quote.amountInFormatted,
          depositAddress: nearQuote.quote.depositAddress,
          destinationAddress: destinationSolanaAddress,
          exactOutUsdc,
          status: "PENDING_DEPOSIT",
        },
      });
    }

    return NextResponse.json({
      quote: nearQuote.quote,
      intent: intentRecord,
      vibedPayment,
      qrDataUrl,
      destinationSolanaAddress,
      exactOutUsdc,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "BRIDGE_QUOTE_FAILED",
          message:
            err instanceof Error ? err.message : "Failed to quote cross-chain bridge",
        },
      },
      { status: 400 }
    );
  }
}

export async function GET(req: NextRequest) {
  const depositAddress = req.nextUrl.searchParams.get("depositAddress")?.trim();
  if (!depositAddress) {
    const user = await getAuthenticatedUser(req);
    if (!user) return NextResponse.json({ intents: [] });
    const intents = await prisma.bridgeIntent.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return NextResponse.json({ intents });
  }

  try {
    const status = await getNearIntentStatus(depositAddress);
    await prisma.bridgeIntent
      .updateMany({
        where: { depositAddress },
        data: {
          status: status.status,
          txHash: status.swapDetails?.destinationChainTxHashes?.[0]?.hash || undefined,
        },
      })
      .catch(() => {});
    return NextResponse.json({ status });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "STATUS_ERROR",
          message: err instanceof Error ? err.message : "Status check failed",
        },
      },
      { status: 400 }
    );
  }
}
