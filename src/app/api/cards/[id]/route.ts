import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  VibedApiError,
  getVibedCard,
  getVibedCardCodes,
  getVibedCardTransactions,
  isVibedConfigured,
} from "@/lib/vibed";

export const dynamic = "force-dynamic";

export async function GET(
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
    const reveal = req.nextUrl.searchParams.get("reveal") === "true";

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

    // Local preview card (before VIBED_API_KEY is pasted)
    if (!isVibedConfigured() || record.vibedCardId.startsWith("pp_demo_")) {
      const demoLast4 = record.last4 || "4242";
      return NextResponse.json({
        card: {
          ...record,
          balance_usd: 42.5,
          expiry: "12/29",
          wallet_method: record.type === "standard" ? "link" : "none",
          ...(reveal
            ? {
                number: `539983001029${demoLast4}`,
                cvv: "842",
                billing_address: "100 Main St, Dover, DE 19901, US",
              }
            : {}),
        },
        transactions: [
          {
            id: "tx_demo_1",
            description: "OPENAI *CHATGPT PLUS",
            amount_usd: -20.0,
            status: "success",
            decline_reason: null,
            date: new Date(Date.now() - 3600_000).toISOString(),
          },
          {
            id: "tx_demo_2",
            description: "CURSOR AI PRO",
            amount_usd: -20.0,
            status: "success",
            decline_reason: null,
            date: new Date(Date.now() - 7200_000).toISOString(),
          },
        ],
        codes: [
          {
            code: "482913",
            kind: "payment_3ds",
            received_at: new Date().toISOString(),
          },
        ],
        stale: false,
      });
    }

    // Never log revealed details! Return straight to the verified card owner only.
    const [liveCard, txRes, codesRes] = await Promise.all([
      getVibedCard(record.vibedCardId, reveal),
      getVibedCardTransactions(record.vibedCardId).catch(() => ({
        data: [],
        stale: true,
        as_of: null,
      })),
      getVibedCardCodes(record.vibedCardId).catch(() => ({
        codes: [],
        wallet_code_status: "none",
      })),
    ]);

    // Sync non-sensitive metadata only
    await prisma.cardRecord
      .update({
        where: { id: record.id },
        data: {
          status: liveCard.status || record.status,
          last4: liveCard.last4 || record.last4,
          frozen: Boolean(liveCard.frozen),
          activationPending: Boolean(liveCard.activation_pending),
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        card: {
          ...record,
          ...liveCard,
          vibedCardId: record.vibedCardId,
          label: record.label,
          categoryTag: record.categoryTag,
          activationPending: Boolean(liveCard.activation_pending),
        },
        transactions: txRes.data || [],
        transactionsStale: Boolean(txRes.stale),
        transactionsAsOf: txRes.as_of ?? null,
        codes: codesRes.codes || [],
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, private",
        },
      }
    );
  } catch (err) {
    if (err instanceof VibedApiError) {
      return NextResponse.json(
        {
          error: {
            code: err.code,
            message:
              err.code === "PROVIDER_BUSY"
                ? "Loading your virtual card details — please retry in a moment."
                : err.message,
            retryAfter: err.retryAfter,
          },
        },
        { status: err.status }
      );
    }
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL",
          message: err instanceof Error ? err.message : "Failed to load virtual card",
        },
      },
      { status: 500 }
    );
  }
}
