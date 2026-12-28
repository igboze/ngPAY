import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  VibedApiError,
  freezeVibedCard,
  isVibedConfigured,
  unfreezeVibedCard,
} from "@/lib/vibed";

const schema = z.object({
  frozen: z.boolean(),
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
    const { frozen } = schema.parse(await req.json());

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

    if (isVibedConfigured() && !record.vibedCardId.startsWith("pp_demo_")) {
      if (frozen) {
        await freezeVibedCard(record.vibedCardId);
      } else {
        await unfreezeVibedCard(record.vibedCardId);
      }
    }

    const updated = await prisma.cardRecord.update({
      where: { id: record.id },
      data: {
        frozen,
        status: frozen ? "frozen" : "active",
      },
    });

    return NextResponse.json({ card: updated });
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
          message: err instanceof Error ? err.message : "Could not update card lock",
        },
      },
      { status: 400 }
    );
  }
}
