import { NextResponse } from "next/server";
import { getOrbitHealth } from "@/lib/orbit-service";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await getOrbitHealth();
  return NextResponse.json(health);
}
