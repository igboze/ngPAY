import { NextRequest, NextResponse } from "next/server";
import { getOracleSnapshot } from "@/lib/orbit-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const force = req.nextUrl.searchParams.get("refresh") === "1";
  const snapshot = await getOracleSnapshot(force);
  return NextResponse.json(snapshot);
}
