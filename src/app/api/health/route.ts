import { NextResponse } from "next/server";
import { getRpcServer } from "@/lib/soroban-client";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export const dynamic = "force-dynamic";

export async function GET() {
  let latestLedger: { sequence: number; protocolVersion: number } | null = null;
  let rpcOk = false;

  try {
    const server = getRpcServer();
    const res = await server.getLatestLedger();
    latestLedger = {
      sequence: res.sequence,
      protocolVersion: Number(res.protocolVersion),
    };
    rpcOk = true;
  } catch {
    rpcOk = false;
  }

  return NextResponse.json({
    status: rpcOk ? "ok" : "degraded",
    service: "ngPAY Orbit (Stellar Protocol 30)",
    network: STELLAR_CONFIG.network,
    rpcUrl: STELLAR_CONFIG.rpcUrl,
    latestLedger,
    contracts: STELLAR_CONFIG.contracts,
    oracles: STELLAR_CONFIG.oracles,
    cctp: STELLAR_CONFIG.cctp,
    sep24AnchorDomain: STELLAR_CONFIG.sep24AnchorDomain,
    timestamp: new Date().toISOString(),
  });
}
