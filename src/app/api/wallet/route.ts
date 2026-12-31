import { NextRequest, NextResponse } from "next/server";
import {
  createWalletDemo,
  fundTestnetAccount,
  getAccountBalances,
} from "@/lib/orbit-service";
import { humanizeError } from "@/lib/human-errors";
import { STELLAR_CONFIG, validateStellarAddress } from "@/lib/stellar-config";
import {
  crossSiteRefusal,
  enforceRateLimit,
  envLimit,
  isCrossSiteBrowserRequest,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const pub = req.nextUrl.searchParams.get("publicKey")?.trim() || "";
  const invalid = validateStellarAddress(pub, "Stellar wallet address");
  if (invalid) {
    return NextResponse.json(
      {
        code: "INVALID_ADDRESS",
        error: invalid,
        nextStep: "Double-check that your Stellar address starts with G and is 56 characters long.",
      },
      { status: 400 }
    );
  }
  const balances = await getAccountBalances(pub);
  return NextResponse.json({ publicKey: pub, ...balances });
}

export async function POST(req: NextRequest) {
  try {
    // Creates/funds practice wallets via Friendbot: demo endpoint rules
    // (bug M2) — testnet-only, same-origin browsers, global limit.
    if (!STELLAR_CONFIG.isTestnet) {
      return NextResponse.json(
        {
          code: "DEMO_MAINNET_REFUSED",
          error: "Practice wallets only run on Stellar Testnet.",
          nextStep: "Connect your own wallet instead. No funds moved.",
        },
        { status: 503 }
      );
    }
    if (isCrossSiteBrowserRequest(req)) return crossSiteRefusal();
    const hostname = requestHostname(req);
    let limited = await enforceRateLimit({
      scope: "demo-wallet",
      key: requestClientKey(req),
      limit: envLimit("DEMO_WALLET_RATE_LIMIT_PER_MINUTE", 5),
      fail: "closed",
      hostname,
    });
    if (limited.allowed) {
      limited = await enforceRateLimit({
        scope: "demo-wallet-global",
        key: "global",
        limit: envLimit("DEMO_WALLET_GLOBAL_RATE_LIMIT_PER_MINUTE", 30),
        fail: "closed",
        hostname,
      });
    }
    const refusal = rateLimitRefusal(limited);
    if (refusal) return refusal;

    const body = (await req.json().catch(() => ({}))) as {
      publicKey?: string;
      createDemo?: boolean;
    };

    if (body.createDemo) {
      const demo = await createWalletDemo();
      return NextResponse.json(demo);
    }

    const pub = (body.publicKey || "").trim();
    const invalid = validateStellarAddress(pub, "Stellar wallet address");
    if (invalid) {
      return NextResponse.json(
        {
          code: "INVALID_ADDRESS",
          error: invalid,
          nextStep: "Paste a valid 56-character Stellar address starting with G.",
        },
        { status: 400 }
      );
    }

    const funded = await fundTestnetAccount(pub);
    const balances = await getAccountBalances(pub);
    return NextResponse.json({
      publicKey: pub,
      ...balances,
      funded: balances.funded || funded,
    });
  } catch (err) {
    const human = humanizeError(err, { surface: "wallet" });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 500 }
    );
  }
}
