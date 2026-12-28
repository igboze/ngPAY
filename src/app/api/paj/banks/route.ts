import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import {
  FALLBACK_NG_BANKS,
  isPajConfigured,
  listPajBanks,
  resolvePajBankAccount,
} from "@/lib/paj";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getAuthenticatedUser(req);
  let token: string | null = null;

  if (user) {
    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (dbUser?.pajSessionToken) {
      try {
        const decrypted = decryptSecret(dbUser.pajSessionToken);
        if (decrypted !== "paj_demo_session_token") token = decrypted;
      } catch {
        // Ignore invalid legacy secret
      }
    }
  }

  const res = await listPajBanks(token);
  return NextResponse.json(res);
}

const resolveSchema = z.object({
  bankId: z.string().min(1),
  accountNumber: z.string().regex(/^\d{10}$/, "Nigerian NUBAN must be 10 digits"),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in required." } },
        { status: 401 }
      );
    }

    const { bankId, accountNumber } = resolveSchema.parse(await req.json());
    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });

    let sessionToken: string | null = null;
    if (dbUser?.pajSessionToken) {
      try {
        sessionToken = decryptSecret(dbUser.pajSessionToken);
      } catch {
        sessionToken = null;
      }
    }

    if (
      !isPajConfigured() ||
      !sessionToken ||
      sessionToken === "paj_demo_session_token"
    ) {
      const bank =
        FALLBACK_NG_BANKS.find((b) => b.id === bankId) || FALLBACK_NG_BANKS[0];
      const accountName = "NGPAY DEMO ACCOUNT HOLDER";
      await prisma.savedBankAccount.upsert({
        where: {
          userId_bankCode_accountNumber: {
            userId: user.id,
            bankCode: bank.code,
            accountNumber,
          },
        },
        update: { accountName, bankName: bank.name, bankId: bank.id },
        create: {
          userId: user.id,
          bankId: bank.id,
          bankCode: bank.code,
          bankName: bank.name,
          accountNumber,
          accountName,
        },
      });
      return NextResponse.json({
        accountName,
        accountNumber,
        bank,
        simulated: true,
      });
    }

    const resolved = await resolvePajBankAccount(
      sessionToken,
      bankId,
      accountNumber
    );

    await prisma.savedBankAccount.upsert({
      where: {
        userId_bankCode_accountNumber: {
          userId: user.id,
          bankCode: resolved.bank.code,
          accountNumber: resolved.accountNumber,
        },
      },
      update: {
        accountName: resolved.accountName,
        bankName: resolved.bank.name,
        bankId: resolved.bank.id,
      },
      create: {
        userId: user.id,
        bankId: resolved.bank.id,
        bankCode: resolved.bank.code,
        bankName: resolved.bank.name,
        accountNumber: resolved.accountNumber,
        accountName: resolved.accountName,
      },
    });

    return NextResponse.json(resolved);
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "RESOLVE_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Could not resolve Nigerian bank account",
        },
      },
      { status: 400 }
    );
  }
}
