const TERMINAL_BASE_URL = "https://vibed.cards/api/v1/terminal";

export interface TerminalConfig {
  name: string;
  logo_url?: string;
  accent_color?: string;
  fee_percent: number;
  show_powered_by?: boolean;
  hosted_url?: string;
}

export interface TerminalToken {
  mint: string;
  symbol: string;
  name: string;
  logo?: string;
  decimals: number;
  price: number;
  change24h?: number;
  mcap?: number;
  liquidity?: number;
  volume24h?: number;
  holders?: number;
  trendingRank?: number;
  stock?: boolean;
  listedAt?: string;
  spark?: number[];
  isPinnedNgpay?: boolean;
}

export interface TerminalCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface TerminalTrade {
  id: string;
  side: "buy" | "sell";
  usd: number;
  amount: number;
  price: number;
  wallet: string;
  tx: string;
  at: string;
}

export interface TerminalHolder {
  wallet: string;
  amount: number;
  pct: number;
}

export interface TerminalQuoteResponse {
  quote: {
    amountIn: string;
    amountOut: string;
    minAmountOut: string;
    feeOut: string;
    partnerFee: string;
    route?: string[];
  };
}

export interface TerminalBuildResponse {
  transaction: string; // base64 Solana tx to sign without modification
  fingerprint: string;
  quote: TerminalQuoteResponse["quote"];
}

export interface TerminalSubmitResponse {
  signature: string;
  recorded: boolean;
}

export function getTerminalKey(): string {
  return (process.env.NEXT_PUBLIC_VIBED_TERMINAL_KEY || "").trim();
}

export function isTerminalConfigured(): boolean {
  return getTerminalKey().startsWith("pk_term_");
}

async function terminalFetch<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; keyOverride?: string } = {}
): Promise<T> {
  const key = options.keyOverride || getTerminalKey();
  if (!key) {
    throw new Error(
      "NEXT_PUBLIC_VIBED_TERMINAL_KEY (pk_term_...) is not configured in .env."
    );
  }

  const res = await fetch(`${TERMINAL_BASE_URL}${path}`, {
    method: options.method || "GET",
    headers: {
      "x-vibed-key": key,
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    cache: "no-store",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg =
      (data as { error?: { message?: string } })?.error?.message ||
      `Terminal API error (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function getTerminalConfig(): Promise<TerminalConfig> {
  return terminalFetch<TerminalConfig>("/config");
}

export async function getTerminalTokens(): Promise<{ tokens: TerminalToken[] }> {
  return terminalFetch<{ tokens: TerminalToken[] }>("/tokens");
}

export async function searchTerminalTokens(
  q: string
): Promise<{ tokens: TerminalToken[] }> {
  return terminalFetch<{ tokens: TerminalToken[] }>(
    `/search?q=${encodeURIComponent(q)}`
  );
}

export async function getTerminalToken(mint: string): Promise<TerminalToken> {
  return terminalFetch<TerminalToken>(`/tokens/${encodeURIComponent(mint)}`);
}

export async function getTerminalCandles(
  mint: string,
  tf: "1m" | "5m" | "15m" | "1h" | "4h" | "1D" = "15m"
): Promise<{ candles: TerminalCandle[] }> {
  return terminalFetch<{ candles: TerminalCandle[] }>(
    `/tokens/${encodeURIComponent(mint)}/candles?tf=${tf}`
  );
}

export async function getTerminalTrades(
  mint: string
): Promise<{ trades: TerminalTrade[] }> {
  return terminalFetch<{ trades: TerminalTrade[] }>(
    `/tokens/${encodeURIComponent(mint)}/trades`
  );
}

export async function getTerminalHolders(
  mint: string
): Promise<{ holders: TerminalHolder[] }> {
  return terminalFetch<{ holders: TerminalHolder[] }>(
    `/tokens/${encodeURIComponent(mint)}/holders`
  );
}

export async function quoteTerminalTrade(body: {
  wallet: string;
  mint: string;
  side: "buy" | "sell";
  usd?: number;
  amount?: string;
}): Promise<TerminalQuoteResponse> {
  return terminalFetch<TerminalQuoteResponse>("/quote", {
    method: "POST",
    body,
  });
}

export async function buildTerminalTrade(body: {
  wallet: string;
  mint: string;
  side: "buy" | "sell";
  usd?: number;
  amount?: string;
}): Promise<TerminalBuildResponse> {
  return terminalFetch<TerminalBuildResponse>("/build", {
    method: "POST",
    body,
  });
}

export async function submitTerminalTrade(body: {
  wallet: string;
  mint: string;
  signed_transaction: string;
  fingerprint: string;
}): Promise<TerminalSubmitResponse> {
  return terminalFetch<TerminalSubmitResponse>("/submit", {
    method: "POST",
    body,
  });
}

// Fallback curated list shown ONLY before pk_term_ key is pasted into .env
export const FALLBACK_PREVIEW_TOKENS: TerminalToken[] = [
  {
    mint: "So11111111111111111111111111111111111111112",
    symbol: "SOL",
    name: "Solana",
    decimals: 9,
    price: 188.42,
    change24h: 4.8,
    mcap: 94200000000,
    liquidity: 420000000,
    volume24h: 3400000000,
    holders: 12000000,
    trendingRank: 1,
    stock: false,
    spark: [179.2, 181.5, 183.1, 182.4, 186.0, 188.42],
  },
  {
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    symbol: "TSLAx",
    name: "Tesla Tokenized Stock",
    decimals: 8,
    price: 382.15,
    change24h: 2.3,
    mcap: 48500000,
    liquidity: 4200000,
    volume24h: 9800000,
    holders: 18400,
    trendingRank: 2,
    stock: true,
    spark: [374, 376, 375.2, 379, 381.4, 382.15],
  },
  {
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    symbol: "NVDAx",
    name: "NVIDIA Tokenized Stock",
    decimals: 8,
    price: 146.9,
    change24h: 3.1,
    mcap: 72000000,
    liquidity: 6500000,
    volume24h: 15200000,
    holders: 24900,
    trendingRank: 3,
    stock: true,
    spark: [142.1, 143.0, 144.8, 144.2, 145.9, 146.9],
  },
  {
    mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
    symbol: "AAPLx",
    name: "Apple Tokenized Stock",
    decimals: 8,
    price: 254.3,
    change24h: 1.1,
    mcap: 61000000,
    liquidity: 5100000,
    volume24h: 7900000,
    holders: 19200,
    trendingRank: 4,
    stock: true,
    spark: [251.2, 251.9, 252.5, 253.0, 253.8, 254.3],
  },
  {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk",
    decimals: 5,
    price: 0.0000342,
    change24h: 8.6,
    mcap: 2540000000,
    liquidity: 18500000,
    volume24h: 340000000,
    holders: 980000,
    trendingRank: 5,
    stock: false,
    spark: [0.000031, 0.0000318, 0.0000325, 0.0000331, 0.0000339, 0.0000342],
  },
  {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    decimals: 6,
    price: 1.14,
    change24h: 5.4,
    mcap: 1540000000,
    liquidity: 42000000,
    volume24h: 185000000,
    holders: 740000,
    trendingRank: 6,
    stock: false,
    spark: [1.07, 1.08, 1.1, 1.11, 1.13, 1.14],
  },
];
