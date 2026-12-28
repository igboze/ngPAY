import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { generateShortCode } from "@/lib/crypto";
import { createVibedPayment, isVibedConfigured } from "@/lib/vibed";
import { buildSolanaPayUsdcUrl } from "@/lib/solana";
import { getAppUrl } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Sign in required." } },
      { status: 401 }
    );
  }

  const links = await prisma.paymentLink.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });

  const appUrl = getAppUrl();
  return NextResponse.json({
    links: links.map((l) => ({
      ...l,
      shareUrl: `${appUrl}/p/${l.slug}`,
      blinkUrl: `https://dial.to/?action=solana-action:${encodeURIComponent(
        `${appUrl}/api/actions/${l.slug}`
      )}`,
    })),
  });
}

const createLinkSchema = z.object({
  mode: z.enum(["pay_for_me", "invoice", "group_pool"]),
  title: z.string().min(2).max(80),
  description: z.string().max(240).optional(),
  targetUsd: z.number().min(5).max(50000),
  customSlug: z
    .string()
    .regex(/^[a-z0-9-]{3,32}$/, "Slug must be lowercase letters, numbers, or dashes")
    .optional(),
  cardId: z.string().optional(),
  cardType: z.enum(["online", "standard"]).optional(),
  phone: z.string().optional(),
  splitWalletPct: z.number().min(0).max(100).default(0),
  splitCardPct: z.number().min(0).max(100).default(100),
  splitNgnPct: z.number().min(0).max(100).default(0),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in to create an ngPAY link." } },
        { status: 401 }
      );
    }

    const input = createLinkSchema.parse(await req.json());
    const slug = input.customSlug || `${input.mode.slice(0, 3)}-${generateShortCode(6).toLowerCase()}`;

    let vibedPaymentId: string | null = null;
    let payAddress: string | null = user.solanaAddress || null;
    let payAmount: number = input.targetUsd;
    let checkoutUrl: string | null = null;
    let solanaPayUrl: string | null = null;

    // If linked to a virtual card (or creating one) and Vibed is configured, create a live POST /payments checkout!
    if (isVibedConfigured() && (input.cardId || input.mode === "pay_for_me")) {
      try {
        const payment = await createVibedPayment({
          type: input.cardId ? "topup" : "card",
          card_id: input.cardId || undefined,
          card_type: input.cardType || "online",
          amount_usd: input.targetUsd,
          client_ref: user.id,
          email: user.email || undefined,
          name: input.title.slice(0, 50),
          ...(input.cardType === "standard" && input.phone
            ? { phone: input.phone }
            : {}),
        });
        vibedPaymentId = payment.id;
        payAddress = payment.pay_address;
        payAmount = payment.pay_amount;
        checkoutUrl = payment.checkout_url;
        solanaPayUrl = payment.solana_pay_url || null;
      } catch {
        // Fallback to user's Solana USDC address if card payment couldn't be created
      }
    }

    if (!solanaPayUrl && payAddress) {
      solanaPayUrl = buildSolanaPayUsdcUrl({
        recipient: payAddress,
        amountUsdc: payAmount,
        label: `ngPAY · ${input.title}`,
        message: input.description || "Fund via ngPAY on Solana",
      });
    }

    const link = await prisma.paymentLink.create({
      data: {
        slug,
        userId: user.id,
        mode: input.mode,
        title: input.title,
        description: input.description,
        targetUsd: input.targetUsd,
        cardId: input.cardId || null,
        cardType: input.cardType || "online",
        vibedPaymentId,
        payAddress,
        payAmount,
        checkoutUrl,
        solanaPayUrl,
        splitWalletPct: input.splitWalletPct,
        splitCardPct: input.splitCardPct,
        splitNgnPct: input.splitNgnPct,
      },
    });

    const appUrl = getAppUrl();
    return NextResponse.json(
      {
        link: {
          ...link,
          shareUrl: `${appUrl}/p/${link.slug}`,
          blinkUrl: `https://dial.to/?action=solana-action:${encodeURIComponent(
            `${appUrl}/api/actions/${link.slug}`
          )}`,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "BAD_REQUEST",
          message: err instanceof Error ? err.message : "Could not create link",
        },
      },
      { status: 400 }
    );
  }
}
