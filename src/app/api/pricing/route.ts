import { NextResponse } from "next/server";
import {
  getVibedPricing,
  isVibedConfigured,
  isVibedLiveMode,
  isVibedSandboxMode,
} from "@/lib/vibed";

export const dynamic = "force-dynamic";

async function fetchLiveNgnRate(): Promise<{
  onRampRate: number;
  offRampRate: number;
  source: string;
}> {
  // Try PAJ live rate endpoint first, then public FX fallback
  try {
    const res = await fetch("https://api.paj.cash/pub/rate", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      const onRamp = Number(
        data?.onRampRate?.rate ?? data?.onRampRate ?? data?.buy ?? data?.rate
      );
      const offRamp = Number(
        data?.offRampRate?.rate ?? data?.offRampRate ?? data?.sell ?? data?.rate
      );
      if (onRamp > 500 && offRamp > 500) {
        return { onRampRate: onRamp, offRampRate: offRamp, source: "paj_live" };
      }
    }
  } catch {
    // fallback below
  }

  // Fallback reference NGN/USD market rate (updated live when PAJ session/rate responds)
  return { onRampRate: 1580, offRampRate: 1555, source: "reference" };
}

export async function GET() {
  const [vibedPricing, ngnRate] = await Promise.all([
    getVibedPricing(),
    fetchLiveNgnRate(),
  ]);

  return NextResponse.json({
    vibed: vibedPricing,
    ngn: ngnRate,
    mode: {
      vibedConfigured: isVibedConfigured(),
      livemode: isVibedLiveMode(),
      sandboxMode: isVibedSandboxMode(),
    },
  });
}
