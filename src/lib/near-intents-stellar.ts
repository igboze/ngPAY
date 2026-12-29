const ONECLICK_BASE_URL = "https://1click.chaindefuser.com";

export interface NearIntentToken {
  assetId: string;
  decimals: number;
  blockchain: string;
  symbol: string;
  price?: number;
}

let cache: { tokens: NearIntentToken[]; ts: number } | null = null;

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const jwt = (process.env.NEAR_INTENTS_JWT || "").trim();
  if (jwt) h["Authorization"] = `Bearer ${jwt}`;
  return h;
}

const ORIGIN_CHAINS = ["tron", "bsc", "base", "arb", "pol", "eth", "sol", "ton", "btc", "near"];
const ORIGIN_SYMBOLS = new Set(["USDT", "USDC", "ETH", "BNB", "SOL", "TRX", "TON", "BTC", "NEAR"]);

export function chainDisplayName(chain: string): string {
  const map: Record<string, string> = {
    tron: "Tron (TRC-20)",
    bsc: "BNB Chain (BEP-20)",
    base: "Base",
    arb: "Arbitrum",
    pol: "Polygon",
    eth: "Ethereum",
    sol: "Solana",
    ton: "TON",
    btc: "Bitcoin",
    near: "NEAR",
    stellar: "Stellar",
  };
  return map[chain.toLowerCase()] || chain.toUpperCase();
}

export async function getStellarCrossChainTokens(): Promise<{
  stellarDestinations: NearIntentToken[];
  origins: Array<NearIntentToken & { chainLabel: string }>;
}> {
  let all: NearIntentToken[];
  if (cache && Date.now() - cache.ts < 5 * 60_000) {
    all = cache.tokens;
  } else {
    const res = await fetch(`${ONECLICK_BASE_URL}/v0/tokens`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`NEAR Intents /v0/tokens failed (${res.status})`);
    all = (await res.json()) as NearIntentToken[];
    cache = { tokens: all, ts: Date.now() };
  }

  const stellarDestinations = all.filter(
    (t) => t.blockchain.toLowerCase() === "stellar"
  );

  const origins = all
    .filter(
      (t) =>
        ORIGIN_CHAINS.includes(t.blockchain.toLowerCase()) &&
        ORIGIN_SYMBOLS.has(t.symbol.toUpperCase())
    )
    .sort((a, b) => {
      const ai = ORIGIN_CHAINS.indexOf(a.blockchain.toLowerCase());
      const bi = ORIGIN_CHAINS.indexOf(b.blockchain.toLowerCase());
      if (ai !== bi) return ai - bi;
      const aStable = a.symbol === "USDT" || a.symbol === "USDC" ? 0 : 1;
      const bStable = b.symbol === "USDT" || b.symbol === "USDC" ? 0 : 1;
      return aStable - bStable;
    })
    .map((t) => ({ ...t, chainLabel: chainDisplayName(t.blockchain) }));

  return { stellarDestinations, origins };
}

export async function quoteAnyChainToStellar(params: {
  originAsset: string;
  destinationAsset: string;
  destinationDecimals: number;
  exactOutAmount: number;
  recipientStellarAddress: string;
  refundAddress: string;
  dry?: boolean;
}) {
  const baseUnits = Math.ceil(
    params.exactOutAmount * 10 ** params.destinationDecimals
  ).toString();
  const deadline = new Date(Date.now() + 30 * 60_000).toISOString();

  const res = await fetch(`${ONECLICK_BASE_URL}/v0/quote`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      dry: params.dry ?? true,
      swapType: "EXACT_OUTPUT",
      slippageTolerance: 100,
      originAsset: params.originAsset,
      depositType: "ORIGIN_CHAIN",
      destinationAsset: params.destinationAsset,
      amount: baseUnits,
      refundTo: params.refundAddress,
      refundType: "ORIGIN_CHAIN",
      recipient: params.recipientStellarAddress,
      recipientType: "DESTINATION_CHAIN",
      deadline,
    }),
    cache: "no-store",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { message?: string; error?: string })?.message ||
        (data as { error?: string })?.error ||
        `NEAR Intents quote error (${res.status})`
    );
  }
  return data;
}
