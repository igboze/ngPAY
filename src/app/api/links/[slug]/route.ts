import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { getVibedPayment, isVibedConfigured } from "@/lib/vibed";
import { getAppUrl } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;

  const link = await prisma.paymentLink.findUnique({
    where: { slug },
    include: {
      user: {
        select: {
          ngpayHandle: true,
          solanaAddress: true,
          ngpayTier: true,
        },
      },
    },
  });

  if (!link) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "ngPAY link not found." } },
      { status: 404 }
    );
  }

  let livePaymentStatus: string | null = null;
  if (link.vibedPaymentId && isVibedConfigured()) {
    try {
      const p = await getVibedPayment(link.vibedPaymentId);
      livePaymentStatus = p.status;
      if (p.status === "completed" && link.status !== "completed") {
        await prisma.paymentLink
          .update({
            where: { id: link.id },
            data: {
              status: "completed",
              fundedUsd: link.targetUsd,
              contributions: { increment: 1 },
            },
          })
          .catch(() => {});
      }
    } catch {
      // Ignore transient poll errors
    }
  }

  const qrTarget = link.solanaPayUrl || link.payAddress || "";
  const qrDataUrl = qrTarget
    ? await QRCode.toDataURL(qrTarget, { width: 240, margin: 2 })
    : null;

  const appUrl = getAppUrl();

  return NextResponse.json({
    link: {
      id: link.id,
      slug: link.slug,
      mode: link.mode,
      title: link.title,
      description: link.description,
      targetUsd: link.targetUsd,
      fundedUsd: link.fundedUsd,
      contributions: link.contributions,
      cardType: link.cardType,
      vibedPaymentId: link.vibedPaymentId,
      payAddress: link.payAddress,
      payAmount: link.payAmount || link.targetUsd,
      checkoutUrl: link.checkoutUrl,
      solanaPayUrl: link.solanaPayUrl,
      splitWalletPct: link.splitWalletPct,
      splitCardPct: link.splitCardPct,
      splitNgnPct: link.splitNgnPct,
      status: livePaymentStatus === "completed" ? "completed" : link.status,
      livePaymentStatus,
      creatorHandle: link.user.ngpayHandle || "ngpay_user",
      creatorTier: link.user.ngpayTier,
      qrDataUrl,
      actionUrl: `${appUrl}/api/actions/${link.slug}`,
      blinkUrl: `https://dial.to/?action=solana-action:${encodeURIComponent(
        `${appUrl}/api/actions/${link.slug}`
      )}`,
    },
  });
}
