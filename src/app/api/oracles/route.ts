import { NextResponse } from "next/server";
import { xdr } from "@stellar/stellar-sdk";
import { readReflectorPrice, simulateRead } from "@/lib/soroban-client";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export const dynamic = "force-dynamic";

interface OracleSnapshot {
  fetchedAt: number;
  fx: {
    ngnPerUsd: number;
    eurUsd: number | null;
    gbpUsd: number | null;
    source: string;
    oracleContract: string;
    timestamp: number;
  };
  crypto: {
    xlmUsd: number | null;
    usdcUsd: number | null;
    btcUsd: number | null;
    ethUsd: number | null;
    oracleContract: string;
  };
  guardedOnChain: {
    contractId: string | null;
    xlmGuard: unknown | null;
  };
}

let cache: OracleSnapshot | null = null;

export async function GET() {
  if (cache && Date.now() - cache.fetchedAt < 30_000) {
    return NextResponse.json({ ...cache, cached: true });
  }

  const [xlm, usdc, btc, eth, ngn, eur, gbp] = await Promise.all([
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "XLM"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "USDC"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "BTC"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "ETH"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorFx, "NGN"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorFx, "EUR"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorFx, "GBP"),
  ]);

  // Reflector Testnet FX covers EUR/GBP/CHF/CAD/MXN/ARS/BRL/THB/XAU.
  // If NGN is present on-chain (e.g. Mainnet / custom SEP-40 feed), use it directly;
  // otherwise fetch live USD/NGN spot rate from open.er-api.com with clear source provenance.
  let ngnPerUsd = 1565;
  let ngnSource = "reference_fallback";
  let ngnTs = Math.floor(Date.now() / 1000);
  if (ngn && ngn.price > 0) {
    ngnPerUsd =
      ngn.price < 1
        ? Number((1 / ngn.price).toFixed(2))
        : Number(ngn.price.toFixed(2));
    ngnSource = "reflector_fx_live";
    ngnTs = ngn.timestamp;
  } else {
    try {
      const fxRes = await fetch("https://open.er-api.com/v6/latest/USD", {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (fxRes.ok) {
        const fxJson = (await fxRes.json()) as {
          rates?: { NGN?: number };
          time_last_update_unix?: number;
        };
        if (fxJson.rates?.NGN && fxJson.rates.NGN > 100) {
          ngnPerUsd = Number(fxJson.rates.NGN.toFixed(2));
          ngnSource = "live_fx_spot_plus_reflector";
          ngnTs = fxJson.time_last_update_unix ?? ngnTs;
        }
      }
    } catch {
      // keep reference fallback
    }
  }

  // Also query deployed ngpay_oracle_guard contract if configured
  let xlmGuard: unknown = null;
  if (STELLAR_CONFIG.contracts.oracleGuard) {
    try {
      const raw = await simulateRead<Record<string, unknown>>(
        STELLAR_CONFIG.contracts.oracleGuard,
        "get_safe_price",
        [xdr.ScVal.scvSymbol("XLM")]
      );
      xlmGuard = JSON.parse(
        JSON.stringify(raw, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
      );
    } catch {
      xlmGuard = null;
    }
  }

  const snapshot: OracleSnapshot = {
    fetchedAt: Date.now(),
    fx: {
      ngnPerUsd,
      eurUsd: eur?.price ?? null,
      gbpUsd: gbp?.price ?? null,
      source: ngnSource,
      oracleContract: STELLAR_CONFIG.oracles.reflectorFx,
      timestamp: ngnTs,
    },
    crypto: {
      xlmUsd: xlm?.price ?? null,
      usdcUsd: usdc?.price ?? 1.0,
      btcUsd: btc?.price ?? null,
      ethUsd: eth?.price ?? null,
      oracleContract: STELLAR_CONFIG.oracles.reflectorCex,
    },
    guardedOnChain: {
      contractId: STELLAR_CONFIG.contracts.oracleGuard || null,
      xlmGuard,
    },
  };

  cache = snapshot;
  return NextResponse.json({ ...snapshot, cached: false });
}
