import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getStellarCrossChainTokens,
  quoteAnyChainToStellar,
} from "@/lib/near-intents-stellar";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { stellarDestinations, origins } = await getStellarCrossChainTokens();
    return NextResponse.json({
      cctp: {
        stellarDomain: STELLAR_CONFIG.cctp.stellarDomain,
        tokenMessengerMinter: STELLAR_CONFIG.cctp.tokenMessengerMinter,
        messageTransmitter: STELLAR_CONFIG.cctp.messageTransmitter,
        cctpForwarder: STELLAR_CONFIG.cctp.cctpForwarder,
        sourceDomains: [
          { name: "Ethereum Sepolia", domain: 0, token: "USDC" },
          { name: "Arbitrum Sepolia", domain: 3, token: "USDC" },
          { name: "Base Sepolia", domain: 6, token: "USDC" },
          { name: "Solana Devnet", domain: 5, token: "USDC" },
        ],
      },
      nearIntents: {
        stellarDestinations,
        origins,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        cctp: STELLAR_CONFIG.cctp,
        nearIntents: { stellarDestinations: [], origins: [] },
        error: err instanceof Error ? err.message : "Could not load bridge tokens",
      },
      { status: 200 }
    );
  }
}

const quoteSchema = z.object({
  originAsset: z.string().min(3),
  destinationAsset: z.string().min(3),
  destinationDecimals: z.number().default(7),
  exactOutAmount: z.number().min(1).max(50000),
  recipientStellarAddress: z.string().min(32),
  refundAddress: z.string().min(6),
  dry: z.boolean().default(true),
});

export async function POST(req: NextRequest) {
  try {
    const input = quoteSchema.parse(await req.json());
    const data = await quoteAnyChainToStellar(input);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bridge quote failed" },
      { status: 400 }
    );
  }
}
