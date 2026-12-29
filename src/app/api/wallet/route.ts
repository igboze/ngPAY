import { NextRequest, NextResponse } from "next/server";
import { Keypair } from "@stellar/stellar-sdk";
import {
  fundTestnetAccount,
  getAccountBalances,
} from "@/lib/soroban-client";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const pub = req.nextUrl.searchParams.get("publicKey")?.trim();
  if (!pub || !pub.startsWith("G")) {
    return NextResponse.json(
      { error: "Valid Stellar G... publicKey required" },
      { status: 400 }
    );
  }
  const balances = await getAccountBalances(pub);
  return NextResponse.json({ publicKey: pub, ...balances });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      publicKey?: string;
      createDemo?: boolean;
    };

    if (body.createDemo) {
      const kp = Keypair.random();
      const funded = await fundTestnetAccount(kp.publicKey());
      const balances = funded
        ? await getAccountBalances(kp.publicKey())
        : { funded: false, xlm: 0, usdc: 0, balances: [] };
      return NextResponse.json({
        publicKey: kp.publicKey(),
        ...balances,
      });
    }

    if (!body.publicKey || !body.publicKey.startsWith("G")) {
      return NextResponse.json(
        { error: "Valid Stellar G... publicKey required" },
        { status: 400 }
      );
    }

    const funded = await fundTestnetAccount(body.publicKey);
    const balances = await getAccountBalances(body.publicKey);
    return NextResponse.json({ publicKey: body.publicKey, ...balances, funded: balances.funded || funded });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Friendbot funding failed" },
      { status: 500 }
    );
  }
}
