import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  VibedApiError,
  createVibedWalletCode,
  isVibedConfigured,
} from "@/lib/vibed";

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

    if (record.type === "online") {
      return NextResponse.json(
        {
          error: {
            code: "WALLET_NOT_SUPPORTED",
            message:
              "Online Shopping virtual cards are for online checkout only. Issue a Standard virtual card ($20.10) for Apple Pay & Google Pay.",
          },
        },
        { status: 409 }
      );
    }

    if (!isVibedConfigured() || record.vibedCardId.startsWith("pp_demo_")) {
      const demoLink = "https://vibed.cards/crypto-card-apple-pay";
      const qrDataUrl = await QRCode.toDataURL(demoLink, {
        width: 240,
        margin: 2,
      });
      return NextResponse.json({
        id: record.vibedCardId,
        status: "link",
        wallet_link: demoLink,
        qrDataUrl,
        preview: true,
      });
    }

    // Never store or log wallet_link — always fetch fresh on demand
    const res = await createVibedWalletCode(record.vibedCardId);
    let qrDataUrl: string | null = null;
    if (res.status === "link" && res.wallet_link) {
      qrDataUrl = await QRCode.toDataURL(res.wallet_link, {
        width: 240,
        margin: 2,
      });
    }

    return NextResponse.json(
      { ...res, qrDataUrl },
      { headers: { "Cache-Control": "no-store, private" } }
    );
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
          code: "INTERNAL",
          message:
            err instanceof Error ? err.message : "Could not create wallet link",
        },
      },
      { status: 500 }
    );
  }
}
