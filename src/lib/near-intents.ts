const ONECLICK_BASE_URL = "https://1click.chaindefuser.com";

export interface NearIntentToken {
  assetId: string;
  decimals: number;
  blockchain: string;
  symbol: string;
  price?: number;
  priceUpdatedAt?: string;
  contractAddress?: string;
}

export interface NearIntentQuoteResponse {
  quote: {
    amountIn: string;
    amountInFormatted: string;
    amountInUsd?: string;
    minAmountIn?: string;
    amountOut: string;
    amountOutFormatted: string;
    amountOutUsd?: string;
    minAmountOut?: string;
    depositAddress?: string;
    deadline?: string;
    timeEstimate?: number;
  };
  quoteRequest?: Record<string, unknown>;
  signature?: string;
  timestamp?: string;
}

export interface NearIntentStatusResponse {
  status:
    | "PENDING_DEPOSIT"
    | "KNOWN_DEPOSIT_TX"
    | "PROCESSING"
    | "SUCCESS"
    | "INCOMPLETE_DEPOSIT"
    | "REFUNDED"
    | "FAILED";
  updatedAt?: string;
  swapDetails?: {
    amountIn?: string;
    amountInFormatted?: string;
    amountOut?: string;
    amountOutFormatted?: string;
    originChainTxHashes?: Array<{ hash: string; explorerUrl?: string }>;
    destinationChainTxHashes?: Array<{ hash: string; explorerUrl?: string }>;
  };
}

let tokenCache: { tokens: NearIntentToken[]; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const jwt = (process.env.NEAR_INTENTS_JWT || "").trim();
  if (jwt) {
    headers["Authorization"] = `Bearer ${jwt}`;
  }
  return headers;
}

export async function getNearIntentTokens(): Promise<NearIntentToken[]> {
  if (tokenCache && Date.now() - tokenCache.fetchedAt < CACHE_TTL_MS) {
    return tokenCache.tokens;
  }

  const res = await fetch(`${ONECLICK_BASE_URL}/v0/tokens`, {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`NEAR Intents /v0/tokens failed (${res.status})`);
  }
  const tokens = (await res.json()) as NearIntentToken[];
  tokenCache = { tokens, fetchedAt: Date.now() };
  return tokens;
}

// Priority chains that Nigerian/African & multi-chain trading-bot users actually hold
const PRIORITY_CHAINS = [
  "tron",
  "bsc",
  "base",
  "arb",
  "pol",
  "eth",
  "ton",
  "btc",
  "near",
  "op",
  "avax",
  "sol",
];

const PRIORITY_SYMBOLS = new Set(["USDT", "USDC", "ETH", "BNB", "TRX", "TON", "BTC", "NEAR", "SOL"]);

export async function getCuratedOriginTokens(): Promise<{
  solanaUsdcAsset: NearIntentToken | null;
  origins: NearIntentToken[];
}> {
  const all = await getNearIntentTokens();

  const solanaUsdcAsset =
    all.find(
      (t) =>
        t.blockchain.toLowerCase() === "sol" &&
        t.symbol.toUpperCase() === "USDC"
    ) || null;

  const filtered = all.filter((t) => {
    const chain = t.blockchain.toLowerCase();
    const sym = t.symbol.toUpperCase();
    if (chain === "sol" && sym === "USDC") return false; // destination itself
    return PRIORITY_CHAINS.includes(chain) && PRIORITY_SYMBOLS.has(sym);
  });

  filtered.sort((a, b) => {
    const ai = PRIORITY_CHAINS.indexOf(a.blockchain.toLowerCase());
    const bi = PRIORITY_CHAINS.indexOf(b.blockchain.toLowerCase());
    if (ai !== bi) return ai - bi;
    // Prefer USDT/USDC first on each chain
    const aStable = a.symbol === "USDT" || a.symbol === "USDC" ? 0 : 1;
    const bStable = b.symbol === "USDT" || b.symbol === "USDC" ? 0 : 1;
    return aStable - bStable;
  });

  return { solanaUsdcAsset, origins: filtered };
}

export function getChainLabel(blockchain: string): string {
  const map: Record<string, string> = {
    tron: "Tron (TRC-20)",
    bsc: "BNB Chain (BEP-20)",
    base: "Base",
    arb: "Arbitrum",
    pol: "Polygon",
    eth: "Ethereum",
    ton: "TON",
    btc: "Bitcoin",
    near: "NEAR",
    op: "Optimism",
    avax: "Avalanche",
    sol: "Solana",
  };
  return map[blockchain.toLowerCase()] || blockchain.toUpperCase();
}

export async function createExactOutputSolanaUsdcQuote(params: {
  originAsset: string;
  exactOutUsdc: number; // e.g. 15.48 USD -> "15480000" (6 decimals)
  recipientSolanaAddress: string;
  refundAddress: string;
  dry?: boolean;
  slippageTolerance?: number;
}): Promise<NearIntentQuoteResponse> {
  const { solanaUsdcAsset } = await getCuratedOriginTokens();
  if (!solanaUsdcAsset) {
    throw new Error("Could not resolve Solana USDC assetId from NEAR Intents registry");
  }

  // Convert USD amount to exact base units (USDC on Solana = 6 decimals)
  const decimals = solanaUsdcAsset.decimals || 6;
  const amountBaseUnits = Math.ceil(params.exactOutUsdc * 10 ** decimals).toString();
  const deadline = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  const body = {
    dry: params.dry ?? false,
    swapType: "EXACT_OUTPUT",
    slippageTolerance: params.slippageTolerance ?? 100, // 1%
    originAsset: params.originAsset,
    depositType: "ORIGIN_CHAIN",
    destinationAsset: solanaUsdcAsset.assetId,
    amount: amountBaseUnits,
    refundTo: params.refundAddress,
    refundType: "ORIGIN_CHAIN",
    recipient: params.recipientSolanaAddress,
    recipientType: "DESTINATION_CHAIN",
    deadline,
  };

  const res = await fetch(`${ONECLICK_BASE_URL}/v0/quote`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(body),
    cache: "no-store",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data as { message?: string; error?: string })?.message ||
      (data as { error?: string })?.error ||
      `NEAR Intents quote failed (${res.status})`;
    throw new Error(msg);
  }
  return data as NearIntentQuoteResponse;
}

export async function getNearIntentStatus(
  depositAddress: string
): Promise<NearIntentStatusResponse> {
  const res = await fetch(
    `${ONECLICK_BASE_URL}/v0/status?depositAddress=${encodeURIComponent(depositAddress)}`,
    {
      headers: getAuthHeaders(),
      cache: "no-store",
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { message?: string })?.message ||
        `NEAR Intents status error (${res.status})`
    );
  }
  return data as NearIntentStatusResponse;
}

export async function submitNearIntentDepositTx(
  depositAddress: string,
  txHash: string
) {
  const res = await fetch(`${ONECLICK_BASE_URL}/v0/deposit/submit`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ depositAddress, txHash }),
    cache: "no-store",
  });
  return res.json().catch(() => ({}));
}
