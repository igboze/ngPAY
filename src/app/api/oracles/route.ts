import { NextRequest, NextResponse } from "next/server";
import { getOracleSnapshot } from "@/lib/orbit-service";
import {
  enforceRateLimit,
  envLimit,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const force = req.nextUrl.searchParams.get("refresh") === "1";
  // Public read: degrade locally if the global limiter errors. Forced
  // refresh bypasses the 30s cache and hits RPCs, so it is tighter.
  const rl = await enforceRateLimit({
    scope: force ? "oracles-refresh" : "oracles",
    key: requestClientKey(req),
    limit: force
      ? envLimit("ORACLES_REFRESH_RATE_LIMIT_PER_MINUTE", 10)
      : envLimit("ORACLES_RATE_LIMIT_PER_MINUTE", 120),
    fail: "open",
    hostname: requestHostname(req),
  });
  const refusal = rateLimitRefusal(rl);
  if (refusal) return refusal;
  const snapshot = await getOracleSnapshot(force);
  return NextResponse.json(snapshot);
}
