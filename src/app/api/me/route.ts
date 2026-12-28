import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser, isPrivyConfigured } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getSolanaWalletBalances } from "@/lib/solana";
import { generateShortCode } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in to continue." } },
        { status: 401 }
      );
    }

    const balances = user.solanaAddress
      ? await getSolanaWalletBalances(user.solanaAddress)
      : {
          sol: 0,
          usdc: 0,
          ngpay: 0,
          needsStarterGas: true,
          tier: "standard" as const,
        };

    // Persist updated holder tier if it changed
    if (balances.tier !== user.ngpayTier) {
      await prisma.user
        .update({ where: { id: user.id }, data: { ngpayTier: balances.tier } })
        .catch(() => {});
      user.ngpayTier = balances.tier;
    }

    const [cardsCount, linksCount, tradesCount, pajOrdersCount, savedBanks] =
      await Promise.all([
        prisma.cardRecord.count({ where: { userId: user.id } }),
        prisma.paymentLink.count({ where: { userId: user.id } }),
        prisma.tradeReceipt.count({ where: { userId: user.id } }),
        prisma.pajRampOrder.count({ where: { userId: user.id } }),
        prisma.savedBankAccount.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: "desc" },
        }),
      ]);

    const botUsername = (
      process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || "ngPAY_bot"
    ).replace(/^@/, "");

    return NextResponse.json({
      user,
      balances,
      savedBanks,
      stats: { cardsCount, linksCount, tradesCount, pajOrdersCount },
      telegramDeepLink: user.telegramLinkCode
        ? `https://t.me/${botUsername}?start=link_${user.telegramLinkCode}`
        : null,
      privyConfigured: isPrivyConfigured(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL",
          message: err instanceof Error ? err.message : "Failed to load profile",
        },
      },
      { status: 500 }
    );
  }
}

const patchSchema = z.object({
  ngpayHandle: z
    .string()
    .regex(/^[a-z0-9_]{3,24}$/, "Handle must be 3-24 lowercase letters, digits, or _")
    .optional(),
  phone: z.string().min(8).max(20).optional(),
  solanaAddress: z.string().min(32).max(64).optional(),
  referralSource: z.string().max(40).optional(),
  rotateTelegramCode: z.boolean().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in to continue." } },
        { status: 401 }
      );
    }

    const body = patchSchema.parse(await req.json());
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        ...(body.ngpayHandle !== undefined ? { ngpayHandle: body.ngpayHandle } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.solanaAddress !== undefined
          ? { solanaAddress: body.solanaAddress }
          : {}),
        ...(body.referralSource !== undefined
          ? { referralSource: body.referralSource }
          : {}),
        ...(body.rotateTelegramCode
          ? { telegramLinkCode: generateShortCode(10) }
          : {}),
      },
    });

    return NextResponse.json({
      user: {
        ...user,
        ngpayHandle: updated.ngpayHandle,
        phone: updated.phone,
        solanaAddress: updated.solanaAddress,
        telegramLinkCode: updated.telegramLinkCode,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "BAD_REQUEST",
          message: err instanceof Error ? err.message : "Invalid profile update",
        },
      },
      { status: 400 }
    );
  }
}
