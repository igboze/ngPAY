import { NextResponse } from "next/server";
import { getChainLabel, getCuratedOriginTokens } from "@/lib/near-intents";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { solanaUsdcAsset, origins } = await getCuratedOriginTokens();
    return NextResponse.json({
      solanaUsdcAsset,
      origins: origins.map((t) => ({
        ...t,
        chainLabel: getChainLabel(t.blockchain),
      })),
      jwtConfigured: Boolean((process.env.NEAR_INTENTS_JWT || "").trim()),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "NEAR_INTENTS_UNAVAILABLE",
          message:
            err instanceof Error
              ? err.message
              : "Could not load NEAR Intents tokens",
        },
        origins: [],
      },
      { status: 502 }
    );
  }
}
