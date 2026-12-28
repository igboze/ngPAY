import { NextRequest, NextResponse } from "next/server";
import { verifyHmacSha256Hex } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { pushTelegramAlert } from "@/lib/telegram";
import { isVibedLiveMode } from "@/lib/vibed";

export const dynamic = "force-dynamic";

interface VibedWebhookPayload {
  id: string;
  type: string;
  created_at?: string;
  livemode?: boolean;
  data?: {
    card_id?: string;
    client_ref?: string;
    status?: string;
    reason?: string;
    refunded_usd?: number;
    amount_usd?: number;
    merchant?: string;
    description?: string;
    decline_reason?: string | null;
    code?: string;
    kind?: string;
    payment?: {
      id?: string;
      status?: string;
      purpose?: string;
      card_id?: string;
      client_ref?: string;
      amount_usd?: number;
      card_type?: string;
    };
  };
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-vibed-signature");
  const isTestHeader = req.headers.get("x-vibed-test") === "1";
  const secret = (process.env.VIBED_WEBHOOK_SECRET || "").trim();

  // Verify HMAC-SHA256 signature on raw body when secret is configured
  if (secret) {
    const valid = verifyHmacSha256Hex(rawBody, signature, secret);
    if (!valid) {
      return NextResponse.json(
        { error: { code: "INVALID_SIGNATURE", message: "Invalid X-Vibed-Signature" } },
        { status: 401 }
      );
    }
  }

  let event: VibedWebhookPayload;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_JSON", message: "Invalid JSON body" } },
      { status: 400 }
    );
  }

  // Ignore sandbox events if running strictly in live production mode
  if (isVibedLiveMode() && (isTestHeader || event.livemode === false)) {
    return NextResponse.json({ received: true, ignored: "sandbox_in_livemode" });
  }

  const eventId = event.id || `evt_${Date.now()}`;
  const existing = await prisma.vibedWebhookEvent.findUnique({
    where: { eventId },
  });
  if (existing) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  const data = event.data || {};
  const cardId = data.card_id || data.payment?.card_id || null;
  const clientRef = data.client_ref || data.payment?.client_ref || null;

  await prisma.vibedWebhookEvent.create({
    data: {
      eventId,
      eventType: event.type,
      livemode: Boolean(event.livemode),
      cardId,
      clientRef,
      payload: JSON.parse(rawBody),
    },
  });

  // Resolve owning user from client_ref or CardRecord
  let userId: string | null = clientRef;
  if (!userId && cardId) {
    const rec = await prisma.cardRecord.findUnique({
      where: { vibedCardId: cardId },
    });
    userId = rec?.userId || null;
  }

  try {
    switch (event.type) {
      case "card.issued": {
        if (cardId && userId) {
          await prisma.cardRecord.upsert({
            where: { vibedCardId: cardId },
            update: { status: data.status || "active" },
            create: {
              vibedCardId: cardId,
              userId,
              type: "standard",
              label: "ngPAY Virtual Card",
              status: data.status || "active",
              activationPending: true,
              livemode: Boolean(event.livemode),
            },
          });
          await pushTelegramAlert(
            userId,
            "💳 *Your ngPAY Virtual Card is issued!*\nAdd its first top-up to finish activation."
          );
        }
        break;
      }

      case "card.failed": {
        if (cardId) {
          await prisma.cardRecord
            .updateMany({
              where: { vibedCardId: cardId },
              data: { status: "failed", activationPending: false },
            })
            .catch(() => {});
        }
        if (userId) {
          await pushTelegramAlert(
            userId,
            `⚠️ *Virtual card cancelled & refunded*\nReason: ${
              data.reason || "Activation timed out"
            }\nRefunded: $${data.refunded_usd ?? 0} USD back to balance.`
          );
        }
        break;
      }

      case "card.otp": {
        if (userId && data.code) {
          await pushTelegramAlert(
            userId,
            `🔐 *ngPAY 3-D Secure Verification Code*\n\nCode: \`${data.code}\`\nKind: ${
              data.kind || "payment_3ds"
            }\n\nNever share this code. Tap below if you did not make this purchase.`,
            cardId || undefined
          );
        }
        break;
      }

      case "card.transaction": {
        if (userId) {
          const merchant = data.merchant || data.description || "Card merchant";
          const amt = Math.abs(Number(data.amount_usd ?? 0)).toFixed(2);
          const declined = data.status === "declined" || Boolean(data.decline_reason);
          await pushTelegramAlert(
            userId,
            declined
              ? `❌ *Virtual Card Declined*\nMerchant: *${merchant}*\nAmount: $${amt}\nReason: ${
                  data.decline_reason || "Declined"
                }`
              : `✅ *Virtual Card Purchase*\nMerchant: *${merchant}*\nAmount: $${amt}`,
            cardId || undefined
          );
        }
        break;
      }

      case "topup.completed": {
        if (userId) {
          await pushTelegramAlert(
            userId,
            `⚡ *Virtual Card Top-Up Completed!*\nAmount: $${Number(
              data.amount_usd ?? 0
            ).toFixed(2)} USD is now live on your card.`
          );
        }
        break;
      }

      case "payment.completed": {
        const pay = data.payment;
        if (pay?.id) {
          await prisma.paymentLink
            .updateMany({
              where: { vibedPaymentId: pay.id },
              data: {
                status: "completed",
                fundedUsd: pay.amount_usd || undefined,
              },
            })
            .catch(() => {});
        }
        if (pay?.card_id && userId) {
          await prisma.cardRecord.upsert({
            where: { vibedCardId: pay.card_id },
            update: { status: "active" },
            create: {
              vibedCardId: pay.card_id,
              userId,
              type: pay.card_type || "online",
              label: "ngPAY Virtual Card",
              status: "active",
              activationPending: pay.card_type === "standard",
              livemode: Boolean(event.livemode),
            },
          });
          await pushTelegramAlert(
            userId,
            `🎉 *Payment Received & Virtual Card Loaded!*\nAmount: $${Number(
              pay.amount_usd ?? 0
            ).toFixed(2)} USD`
          );
        }
        break;
      }

      case "payment.failed":
      case "payment.underpaid":
      case "payment.expired": {
        const pay = data.payment;
        if (pay?.id) {
          await prisma.paymentLink
            .updateMany({
              where: { vibedPaymentId: pay.id },
              data: { status: event.type.replace("payment.", "") },
            })
            .catch(() => {});
        }
        if (userId) {
          await pushTelegramAlert(
            userId,
            `⚠️ *Payment status update:* \`${event.type}\`. Open ngPAY for details.`
          );
        }
        break;
      }

      default:
        break;
    }
  } catch {
    // Still return 200 after storing event so Vibed does not retry infinitely
  }

  return NextResponse.json({ received: true, eventId, type: event.type });
}
