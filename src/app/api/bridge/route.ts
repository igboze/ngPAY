import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getBridgeSnapshot,
  lookupCctpAttestation,
  quoteAnyChainToStellar,
} from "@/lib/orbit-service";
import { STELLAR_CONFIG } from "@/lib/stellar-config";
import { humanizeError } from "@/lib/human-errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await getBridgeSnapshot();
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      {
        cctp: STELLAR_CONFIG.cctp,
        nearIntents: {
          stellarDestinations: [],
          origins: [],
          liveDepositEnabled: false,
        },
        error:
          err instanceof Error ? err.message : "Could not load bridge tokens",
      },
      { status: 200 }
    );
  }
}

const postSchema = z.union([
  z.object({
    action: z.literal("cctp_attestation"),
    sourceDomain: z.number().int().min(0).max(30),
    transactionHash: z.string().min(10),
  }),
  z.object({
    action: z.literal("near_quote").optional(),
    originAsset: z.string().min(3),
    destinationAsset: z.string().min(3),
    destinationDecimals: z.number().default(7),
    exactOutAmount: z.number().min(1).max(50000),
    recipientStellarAddress: z.string().min(32),
    refundAddress: z.string().min(6),
    dry: z.boolean().default(true),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const input = postSchema.parse(await req.json());
    if ("action" in input && input.action === "cctp_attestation") {
      const res = await lookupCctpAttestation(
        input.sourceDomain,
        input.transactionHash
      );
      return NextResponse.json(res);
    }

    const quoteInput = input as {
      originAsset: string;
      destinationAsset: string;
      destinationDecimals: number;
      exactOutAmount: number;
      recipientStellarAddress: string;
      refundAddress: string;
      dry: boolean;
    };
    const data = await quoteAnyChainToStellar(quoteInput);
    return NextResponse.json(data);
  } catch (err) {
    const human = humanizeError(err, { surface: "rails" });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 400 }
    );
  }
}
