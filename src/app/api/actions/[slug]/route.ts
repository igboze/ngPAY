import { NextRequest, NextResponse } from "next/server";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import { prisma } from "@/lib/db";
import { getSolanaRpcUrl, SOLANA_USDC_MINT } from "@/lib/solana";
import { getAppUrl } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const ACTIONS_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.2.1",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTIONS_CORS_HEADERS });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const link = await prisma.paymentLink.findUnique({ where: { slug } });
  const appUrl = getAppUrl();

  if (!link) {
    return NextResponse.json(
      { error: "ngPAY Blink link not found" },
      { status: 404, headers: ACTIONS_CORS_HEADERS }
    );
  }

  const amount = Number((link.payAmount || link.targetUsd).toFixed(2));
  const modeLabel =
    link.mode === "invoice"
      ? "Pay Freelancer Invoice"
      : link.mode === "group_pool"
        ? "Chip In to Group Virtual Card"
        : "Fund Virtual Card (Pay-for-Me)";

  return NextResponse.json(
    {
      type: "action",
      icon: `${appUrl}/icon.svg`,
      title: `ngPAY · ${link.title}`,
      description:
        link.description ||
        `${modeLabel} with USDC on Solana. Instant virtual card settlement via Vibed.`,
      label: `Send $${amount} USDC`,
      links: {
        actions: [
          {
            label: `Pay $${amount} USDC`,
            href: `${appUrl}/api/actions/${slug}?amount=${amount}`,
          },
          ...(link.mode === "group_pool"
            ? [
                {
                  label: "Chip in $10",
                  href: `${appUrl}/api/actions/${slug}?amount=10`,
                },
                {
                  label: "Chip in $25",
                  href: `${appUrl}/api/actions/${slug}?amount=25`,
                },
              ]
            : []),
        ],
      },
    },
    { headers: ACTIONS_CORS_HEADERS }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const link = await prisma.paymentLink.findUnique({ where: { slug } });
    if (!link || !link.payAddress) {
      return NextResponse.json(
        { error: "Payment destination not available for this Blink." },
        { status: 404, headers: ACTIONS_CORS_HEADERS }
      );
    }

    const body = (await req.json()) as { account?: string };
    if (!body.account) {
      return NextResponse.json(
        { error: "Missing payer Solana account" },
        { status: 400, headers: ACTIONS_CORS_HEADERS }
      );
    }

    const amountParam = req.nextUrl.searchParams.get("amount");
    const amountUsdc = amountParam
      ? Number(amountParam)
      : Number(link.payAmount || link.targetUsd);

    const payer = new PublicKey(body.account);
    const recipient = new PublicKey(link.payAddress);
    const usdcMint = new PublicKey(SOLANA_USDC_MINT);

    const conn = new Connection(getSolanaRpcUrl(), "confirmed");
    const payerAta = await getAssociatedTokenAddress(usdcMint, payer);
    const recipientAta = await getAssociatedTokenAddress(usdcMint, recipient, true);

    const tx = new Transaction();
    const recipientAtaInfo = await conn.getAccountInfo(recipientAta);
    if (!recipientAtaInfo) {
      tx.add(
        createAssociatedTokenAccountInstruction(payer, recipientAta, recipient, usdcMint)
      );
    }

    const rawAmount = BigInt(Math.round(amountUsdc * 1_000_000));
    tx.add(createTransferInstruction(payerAta, recipientAta, payer, rawAmount));

    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.feePayer = payer;

    const serialized = tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64");

    return NextResponse.json(
      {
        type: "transaction",
        transaction: serialized,
        message: `Funded ngPAY "${link.title}" with $${amountUsdc.toFixed(2)} USDC on Solana!`,
      },
      { headers: ACTIONS_CORS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Could not build Solana Action tx",
      },
      { status: 400, headers: ACTIONS_CORS_HEADERS }
    );
  }
}
