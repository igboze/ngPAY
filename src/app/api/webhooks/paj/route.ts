import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { maybeDripStarterGas } from "@/lib/solana";
import { pushTelegramAlert } from "@/lib/telegram";
import { verifyHmacSha256Hex } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const secret = (process.env.PAJ_WEBHOOK_SECRET || "").trim();
  if (secret) {
    const sig =
      req.headers.get("x-paj-signature") ||
      req.headers.get("x-signature") ||
      "";
    if (!verifyHmacSha256Hex(rawBody, sig, secret)) {
      return NextResponse.json({ error: "Invalid PAJ signature" }, { status: 401 });
    }
  }

  let body: {
    id?: string;
    orderId?: string;
    status?: string;
    amount?: number;
    fiatAmount?: number;
  };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }

  const pajOrderId = body.id || body.orderId;
  if (!pajOrderId) {
    return NextResponse.json({ received: true });
  }

  const order = await prisma.pajRampOrder.findUnique({
    where: { pajOrderId },
    include: { user: true },
  });

  if (!order) {
    return NextResponse.json({ received: true, matched: false });
  }

  const nextStatus = (body.status || "PROCESSING").toUpperCase();
  await prisma.pajRampOrder.update({
    where: { id: order.id },
    data: {
      status: nextStatus,
      ...(body.amount ? { usdcAmount: Number(body.amount) } : {}),
      ...(body.fiatAmount ? { ngnAmount: Number(body.fiatAmount) } : {}),
    },
  });

  if (nextStatus === "COMPLETED") {
    // Auto-drip tiny 0.005 SOL starter gas for new Naira users buying tokens via Trade with Naira
    if (
      order.direction === "onramp" &&
      order.purpose === "trade_with_naira" &&
      order.user.solanaAddress
    ) {
      await maybeDripStarterGas(order.user.solanaAddress).catch(() => {});
    }

    const msg =
      order.direction === "onramp"
        ? order.purpose === "trade_with_naira"
          ? `🇳🇬 *₦${Math.round(order.ngnAmount).toLocaleString()} settled as $${order.usdcAmount.toFixed(2)} USDC on Solana!*\nOpen ngPAY Terminal to complete your *${order.pendingTradeSym || "token"}* purchase.`
          : `🇳🇬 *₦${Math.round(order.ngnAmount).toLocaleString()} settled as $${order.usdcAmount.toFixed(2)} USDC on Solana!*\nTap to load your ngPAY Virtual Card.`
        : `💸 *Naira Payout Sent!*\n₦${Math.round(order.ngnAmount).toLocaleString()} delivered via NIBSS NIP to *${order.bankName || "your bank"}* (${order.accountNumber || ""}).`;

    await pushTelegramAlert(order.userId, msg);
  }

  return NextResponse.json({ received: true, orderId: order.id, status: nextStatus });
}
