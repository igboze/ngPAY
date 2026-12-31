import { createHmac, timingSafeEqual } from "node:crypto";
import { STELLAR_CONFIG, validateStellarAddress } from "./stellar-config";

/**
 * Pure server-side HTTPS REST client for Paj Cash Public API v2 (`https://docs.paj.cash`).
 * - 100% Stellar-native: zero non-Stellar chain SDKs in package.json.
 * - Dynamically checks `/pub/v2/chains` on your `PAJ_API_KEY` to detect whether
 *   `STELLAR` is active, and supports live production orders immediately once
 *   `PAJ_API_KEY` is provisioned as a server/Cloudflare Worker secret.
 */

export interface PajRatesSnapshot {
  onRampRate: number;
  offRampRate: number;
  currency: "NGN";
  updatedAt: string;
  source: "paj_v2_live" | "paj_public_live" | "reference_fallback";
}

export interface PajBank {
  id: string;
  code: string;
  name: string;
  country: string;
  logo?: string;
}

export interface PajChainInfo {
  chain: string;
  name: string;
  isActive: boolean;
}

export interface PajOrderRecord {
  id: string;
  direction: "onramp" | "offramp";
  mode: "live_stellar" | "preview_adapter";
  status: string;
  fiatAmount: number;
  tokenAmount: number;
  currency: "NGN";
  asset: string;
  chain: string;
  rate: number;
  // On-ramp (NGN -> Stellar)
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
  recipientStellar?: string;
  expiresInMinutes?: number;
  // Off-ramp (Stellar -> NGN bank)
  depositAddress?: string;
  payoutBankCode?: string;
  payoutBankName?: string;
  payoutAccountNumber?: string;
  payoutAccountName?: string;
  referenceId?: string;
  note?: string;
  createdAt: string;
}

export interface PajStatusSnapshot {
  configured: boolean;
  environment: "production" | "staging";
  baseUrl: string;
  stellarChainParam: string;
  stellarAssetMint: string;
  stellarEnabledOnKey: boolean;
  forceStellar: boolean;
  canExecuteLiveOrders: boolean;
  activeChains: string[];
  rates: PajRatesSnapshot;
  banks: PajBank[];
  banksLive: boolean;
  minNgnOnramp: number;
  maxNgnOnramp: number;
  statusMessage: string;
}

/**
 * Single source of truth for advertised NGN on-ramp limits (Low:
 * snapshot advertised max ₦50,000 while the API accepted ₦5,000,000
 * and the UI enforced no maximum). Snapshot, API schema, order
 * creation, and UI all use these.
 */
export const PAJ_MIN_NGN_ONRAMP = 1000;
export const PAJ_MAX_NGN_ONRAMP = 50_000;
export const PAJ_MIN_USDC_OFFRAMP = 1;
export const PAJ_MAX_USDC_OFFRAMP = 50_000;

export const FALLBACK_NG_BANKS: PajBank[] = [
  { id: "gtbank", code: "000013", name: "Guaranty Trust Bank (GTBank)", country: "NG" },
  { id: "opay", code: "100004", name: "OPay Digital Services", country: "NG" },
  { id: "kuda", code: "090267", name: "Kuda Microfinance Bank", country: "NG" },
  { id: "palmpay", code: "100033", name: "PalmPay", country: "NG" },
  { id: "moniepoint", code: "090405", name: "Moniepoint Microfinance Bank", country: "NG" },
  { id: "access", code: "000014", name: "Access Bank", country: "NG" },
  { id: "zenith", code: "000015", name: "Zenith Bank", country: "NG" },
  { id: "uba", code: "000004", name: "United Bank for Africa (UBA)", country: "NG" },
  { id: "firstbank", code: "000016", name: "First Bank of Nigeria", country: "NG" },
  { id: "wema", code: "000017", name: "Wema Bank (ALAT)", country: "NG" },
];

// Default Stellar Mainnet USDC Soroban Asset Contract (can be overridden via PAJ_STELLAR_USDC_MINT)
const DEFAULT_STELLAR_USDC_MINT =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";

export function getPajConfig() {
  const apiKey = (process.env.PAJ_API_KEY || "").trim();
  const webhookSecret = (process.env.PAJ_WEBHOOK_SECRET || "").trim();
  const envRaw = (process.env.PAJ_ENV || "production").trim().toLowerCase();
  const environment: "production" | "staging" =
    envRaw === "staging" ? "staging" : "production";
  const baseUrl = (
    process.env.PAJ_BASE_URL ||
    (environment === "staging"
      ? "https://api-staging.paj.cash"
      : "https://api.paj.cash")
  ).replace(/\/$/, "");
  const stellarChainParam = (
    process.env.PAJ_STELLAR_CHAIN || "STELLAR"
  ).trim();
  const stellarAssetMint = (
    process.env.PAJ_STELLAR_USDC_MINT ||
    (STELLAR_CONFIG.network === "testnet"
      ? STELLAR_CONFIG.assets.usdcSac
      : DEFAULT_STELLAR_USDC_MINT)
  ).trim();
  const forceStellar =
    (process.env.PAJ_FORCE_STELLAR || "").trim().toLowerCase() === "true";

  return {
    apiKey,
    webhookSecret,
    configured: apiKey.length > 0,
    environment,
    baseUrl,
    stellarChainParam,
    stellarAssetMint,
    forceStellar,
  };
}

async function pajFetch<T>(
  path: string,
  opts?: {
    method?: "GET" | "POST" | "PATCH";
    body?: Record<string, unknown>;
    requireKey?: boolean;
    timeoutMs?: number;
  }
): Promise<T> {
  const cfg = getPajConfig();
  if (opts?.requireKey && !cfg.apiKey) {
    throw new Error("PAJ_API_KEY_MISSING");
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (cfg.apiKey) headers["x-api-key"] = cfg.apiKey;
  if (opts?.body) headers["Content-Type"] = "application/json";

  const res = await fetch(`${cfg.baseUrl}${path}`, {
    method: opts?.method || "GET",
    headers,
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(opts?.timeoutMs ?? 10_000),
  });

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }

  if (!res.ok) {
    const errObj = json as { message?: string | string[]; error?: string } | null;
    const rawMsg = Array.isArray(errObj?.message)
      ? errObj!.message.join("; ")
      : errObj?.message || errObj?.error || `Paj API HTTP ${res.status}`;
    throw new Error(`PAJ_API_ERROR(${res.status}): ${rawMsg}`);
  }

  return json as T;
}

/**
 * Fetches live NGN on-ramp & off-ramp rates from Paj Cash:
 * 1. If `PAJ_API_KEY` is configured, calls `GET /pub/v2/rate?currency=NGN` (business-fee inclusive).
 * 2. Otherwise falls back to Paj Cash's live public endpoint `GET /pub/rate`.
 */
export async function getPajLiveRates(): Promise<PajRatesSnapshot> {
  const cfg = getPajConfig();

  if (cfg.configured) {
    try {
      const data = await pajFetch<{
        onRampRate?: { rate?: number; createdAt?: string };
        offRampRate?: { rate?: number; createdAt?: string };
      }>("/pub/v2/rate?currency=NGN", { requireKey: true, timeoutMs: 6000 });
      const on = Number(data?.onRampRate?.rate);
      const off = Number(data?.offRampRate?.rate);
      if (on > 200 && off > 200) {
        return {
          onRampRate: Number(on.toFixed(2)),
          offRampRate: Number(off.toFixed(2)),
          currency: "NGN",
          updatedAt:
            data?.onRampRate?.createdAt || new Date().toISOString(),
          source: "paj_v2_live",
        };
      }
    } catch {
      // fall through to public rate endpoint
    }
  }

  try {
    const data = await pajFetch<{
      onRampRate?: { rate?: number; createdAt?: string };
      offRampRate?: { rate?: number; createdAt?: string };
    }>("/pub/rate", { timeoutMs: 6000 });
    const on = Number(data?.onRampRate?.rate);
    const off = Number(data?.offRampRate?.rate);
    if (on > 200 && off > 200) {
      return {
        onRampRate: Number(on.toFixed(2)),
        offRampRate: Number(off.toFixed(2)),
        currency: "NGN",
        updatedAt: data?.onRampRate?.createdAt || new Date().toISOString(),
        source: "paj_public_live",
      };
    }
  } catch {
    // reference fallback below
  }

  return {
    onRampRate: 1500,
    offRampRate: 1475,
    currency: "NGN",
    updatedAt: new Date().toISOString(),
    source: "reference_fallback",
  };
}

/**
 * Queries `/pub/v2/chains` when `PAJ_API_KEY` is configured to detect whether
 * Stellar (`STELLAR`) is active on this partner key.
 */
export async function getPajSupportedChains(): Promise<{
  chains: PajChainInfo[];
  stellarActive: boolean;
}> {
  const cfg = getPajConfig();
  if (!cfg.configured) {
    return { chains: [], stellarActive: false };
  }
  try {
    const raw = await pajFetch<
      Array<{ chain?: string; name?: string; isActive?: boolean }>
    >("/pub/v2/chains", { requireKey: true, timeoutMs: 6000 });
    const list: PajChainInfo[] = (Array.isArray(raw) ? raw : []).map((c) => ({
      chain: String(c.chain || ""),
      name: String(c.name || c.chain || ""),
      isActive: Boolean(c.isActive),
    }));
    const target = cfg.stellarChainParam.toUpperCase();
    const stellarActive = list.some(
      (c) => c.chain.toUpperCase() === target && c.isActive
    );
    return { chains: list, stellarActive };
  } catch {
    return { chains: [], stellarActive: false };
  }
}

/**
 * Fetches Nigerian banks from `GET /pub/v2/bank?country=NG` when `PAJ_API_KEY`
 * is configured, falling back cleanly to major NIBSS banks for preview quotes.
 */
export async function getPajNigerianBanks(
  nameQuery?: string
): Promise<{ banks: PajBank[]; live: boolean }> {
  const cfg = getPajConfig();
  if (cfg.configured) {
    try {
      const qs = new URLSearchParams({ country: "NG" });
      if (nameQuery?.trim()) qs.set("name", nameQuery.trim());
      const raw = await pajFetch<
        Array<{
          id?: string;
          code?: string;
          name?: string;
          country?: string;
          logo?: string;
        }>
      >(`/pub/v2/bank?${qs.toString()}`, { requireKey: true, timeoutMs: 6000 });

      if (Array.isArray(raw) && raw.length > 0) {
        return {
          banks: raw.map((b) => ({
            id: String(b.id || b.code || b.name),
            code: String(b.code || ""),
            name: String(b.name || ""),
            country: String(b.country || "NG"),
            logo: b.logo,
          })),
          live: true,
        };
      }
    } catch {
      // fall through to curated fallback list
    }
  }

  const q = (nameQuery || "").trim().toLowerCase();
  const filtered = q
    ? FALLBACK_NG_BANKS.filter(
        (b) => b.name.toLowerCase().includes(q) || b.code.includes(q)
      )
    : FALLBACK_NG_BANKS;
  return { banks: filtered, live: false };
}

/**
 * Combined snapshot consumed by BOTH Web (`/rails`) and Telegram Bot (`/cashout`, `/ngn`).
 */
export async function getPajSnapshot(): Promise<PajStatusSnapshot> {
  const cfg = getPajConfig();
  const [rates, chainInfo, banksRes] = await Promise.all([
    getPajLiveRates(),
    getPajSupportedChains(),
    getPajNigerianBanks(),
  ]);

  const activeChains = chainInfo.chains
    .filter((c) => c.isActive)
    .map((c) => c.chain);
  const canExecuteLiveOrders =
    cfg.configured && (chainInfo.stellarActive || cfg.forceStellar);

  let statusMessage =
    "Live Paj Cash NGN rates connected. Set PAJ_API_KEY in Cloudflare Worker secrets to enable live Nigerian bank orders.";
  if (cfg.configured && canExecuteLiveOrders) {
    statusMessage = `Paj Cash v2 live (${cfg.environment}) — Stellar (${cfg.stellarChainParam}) NGN on/off-ramp enabled.`;
  } else if (cfg.configured && !canExecuteLiveOrders) {
    statusMessage = `PAJ_API_KEY connected (${cfg.environment}), but ${cfg.stellarChainParam} is not yet marked active on /pub/v2/chains (${activeChains.join(", ") || "checking"}). Showing live NGN quotes in adapter preview mode — set PAJ_FORCE_STELLAR=true once Paj enables Stellar on your key.`;
  }

  return {
    configured: cfg.configured,
    environment: cfg.environment,
    baseUrl: cfg.baseUrl,
    stellarChainParam: cfg.stellarChainParam,
    stellarAssetMint: cfg.stellarAssetMint,
    stellarEnabledOnKey: chainInfo.stellarActive,
    forceStellar: cfg.forceStellar,
    canExecuteLiveOrders,
    activeChains,
    rates,
    banks: banksRes.banks,
    banksLive: banksRes.live,
    minNgnOnramp: PAJ_MIN_NGN_ONRAMP,
    maxNgnOnramp: PAJ_MAX_NGN_ONRAMP,
    statusMessage,
  };
}

/**
 * Creates a Paj Cash v2 NGN -> Stellar USDC On-Ramp Order.
 * - Executes live `POST /pub/v2/onramp` immediately when `PAJ_API_KEY` is configured
 *   and Stellar is active (or `PAJ_FORCE_STELLAR=true`).
 * - Otherwise returns a clearly labelled `preview_adapter` quote (NEVER returns a
 *   real-looking fake NUBAN so no user can accidentally wire real Naira).
 */
export async function createPajStellarOnrampOrder(params: {
  fiatAmountNgn: number;
  recipientStellar: string;
  webhookURL?: string;
  externalUserId?: string;
  referenceId?: string;
}): Promise<PajOrderRecord> {
  const addrErr = validateStellarAddress(
    params.recipientStellar,
    "Recipient Stellar wallet"
  );
  if (addrErr) throw new Error(addrErr);

  const fiatAmount = Math.round(params.fiatAmountNgn);
  if (!Number.isFinite(fiatAmount) || fiatAmount < PAJ_MIN_NGN_ONRAMP) {
    throw new Error(
      `Minimum NGN on-ramp amount is ₦${PAJ_MIN_NGN_ONRAMP.toLocaleString("en-NG")}.`
    );
  }
  if (fiatAmount > PAJ_MAX_NGN_ONRAMP) {
    throw new Error(
      `Maximum NGN on-ramp amount is ₦${PAJ_MAX_NGN_ONRAMP.toLocaleString("en-NG")} per order. Split larger amounts into separate orders.`
    );
  }

  const snap = await getPajSnapshot();
  const cfg = getPajConfig();
  const refId =
    params.referenceId || `ngpay-on-${Date.now().toString(36)}`;

  if (snap.canExecuteLiveOrders) {
    const payload: Record<string, unknown> = {
      fiatAmount,
      currency: "NGN",
      recipient: params.recipientStellar.trim(),
      mint: cfg.stellarAssetMint,
      chain: cfg.stellarChainParam,
      referenceId: refId,
    };
    if (params.webhookURL) payload.webhookURL = params.webhookURL;
    if (params.externalUserId) payload.externalUserId = params.externalUserId;

    const live = await pajFetch<{
      id?: string;
      status?: string;
      fiatAmount?: number;
      amount?: number;
      rate?: number;
      bank?: string;
      accountNumber?: string;
      accountName?: string;
    }>("/pub/v2/onramp", {
      method: "POST",
      body: payload,
      requireKey: true,
    });

    return {
      id: String(live.id || refId),
      direction: "onramp",
      mode: "live_stellar",
      status: String(live.status || "INIT"),
      fiatAmount: Number(live.fiatAmount || fiatAmount),
      tokenAmount: Number(
        live.amount || (fiatAmount / snap.rates.onRampRate).toFixed(2)
      ),
      currency: "NGN",
      asset: "USDC",
      chain: cfg.stellarChainParam,
      rate: Number(live.rate || snap.rates.onRampRate),
      bankName: live.bank,
      accountNumber: live.accountNumber,
      accountName: live.accountName,
      recipientStellar: params.recipientStellar.trim(),
      expiresInMinutes: 60,
      referenceId: refId,
      note: "Transfer the exact NGN amount within 60 minutes. Paj Cash sends Stellar USDC directly to your wallet once the transfer clears.",
      createdAt: new Date().toISOString(),
    };
  }

  // Safe adapter preview — NEVER fabricates a real-looking NUBAN!
  const estUsdc = Number((fiatAmount / snap.rates.onRampRate).toFixed(2));
  return {
    id: `preview_${refId}`,
    direction: "onramp",
    mode: "preview_adapter",
    status: "PREVIEW_ONLY",
    fiatAmount,
    tokenAmount: estUsdc,
    currency: "NGN",
    asset: "USDC",
    chain: cfg.stellarChainParam,
    rate: snap.rates.onRampRate,
    bankName: "Paj Cash Virtual Account (Preview Only)",
    accountNumber: "PREVIEW — DO NOT TRANSFER REAL NAIRA",
    accountName: "Set PAJ_API_KEY in Cloudflare secrets for live NUBAN",
    recipientStellar: params.recipientStellar.trim(),
    expiresInMinutes: 60,
    referenceId: refId,
    note: snap.statusMessage,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Creates a Paj Cash v2 Stellar USDC -> Nigerian Bank NGN Off-Ramp Order.
 * - Executes live `POST /pub/v2/offramp` immediately when `PAJ_API_KEY` is configured
 *   and Stellar is active (or `PAJ_FORCE_STELLAR=true`).
 * - Otherwise returns a clearly labelled `preview_adapter` quote using live Paj Cash rates.
 */
export async function createPajStellarOfframpOrder(params: {
  amountUsdc: number;
  bankCode: string;
  bankName?: string;
  accountNumber: string;
  narration?: string;
  webhookURL?: string;
  externalUserId?: string;
  referenceId?: string;
}): Promise<PajOrderRecord> {
  const acct = params.accountNumber.replace(/\s+/g, "");
  if (!/^\d{10}$/.test(acct)) {
    throw new Error("Enter a valid 10-digit Nigerian NUBAN bank account number.");
  }
  if (!params.bankCode.trim()) {
    throw new Error("Select a Nigerian bank before requesting a payout.");
  }
  if (!Number.isFinite(params.amountUsdc) || params.amountUsdc < PAJ_MIN_USDC_OFFRAMP) {
    throw new Error("Minimum off-ramp amount is $1.00 USDC.");
  }
  if (params.amountUsdc > PAJ_MAX_USDC_OFFRAMP) {
    throw new Error(
      `Maximum off-ramp amount is $${PAJ_MAX_USDC_OFFRAMP.toLocaleString("en-US")} USDC per order.`
    );
  }

  const snap = await getPajSnapshot();
  const cfg = getPajConfig();
  const refId =
    params.referenceId || `ngpay-off-${Date.now().toString(36)}`;
  const matchedBank = snap.banks.find((b) => b.code === params.bankCode.trim());
  const resolvedBankName =
    params.bankName || matchedBank?.name || `Bank ${params.bankCode}`;

  if (snap.canExecuteLiveOrders) {
    const payload: Record<string, unknown> = {
      bankCode: params.bankCode.trim(),
      accountNumber: acct,
      currency: "NGN",
      amount: Number(params.amountUsdc.toFixed(2)),
      mint: cfg.stellarAssetMint,
      chain: cfg.stellarChainParam,
      narration: (params.narration || "ngPAY Orbit Payout").slice(0, 100),
      senderName: "ngPAY Orbit",
      referenceId: refId,
    };
    if (params.webhookURL) payload.webhookURL = params.webhookURL;
    if (params.externalUserId) payload.externalUserId = params.externalUserId;

    const live = await pajFetch<{
      id?: string;
      status?: string;
      address?: string;
      amount?: number;
      fiatAmount?: number;
      rate?: number;
      accountName?: string;
      bank?: string;
    }>("/pub/v2/offramp", {
      method: "POST",
      body: payload,
      requireKey: true,
    });

    return {
      id: String(live.id || refId),
      direction: "offramp",
      mode: "live_stellar",
      status: String(live.status || "INIT"),
      fiatAmount: Math.round(
        Number(live.fiatAmount || params.amountUsdc * snap.rates.offRampRate)
      ),
      tokenAmount: Number(live.amount || params.amountUsdc),
      currency: "NGN",
      asset: "USDC",
      chain: cfg.stellarChainParam,
      rate: Number(live.rate || snap.rates.offRampRate),
      depositAddress: live.address,
      payoutBankCode: params.bankCode.trim(),
      payoutBankName: live.bank || resolvedBankName,
      payoutAccountNumber: acct,
      payoutAccountName: live.accountName,
      referenceId: refId,
      note: "Send the exact Stellar USDC amount to the deposit address above. Paj Cash settles NGN directly into your Nigerian bank account via NIBSS.",
      createdAt: new Date().toISOString(),
    };
  }

  const estNgn = Math.round(params.amountUsdc * snap.rates.offRampRate);
  return {
    id: `preview_${refId}`,
    direction: "offramp",
    mode: "preview_adapter",
    status: "PREVIEW_ONLY",
    fiatAmount: estNgn,
    tokenAmount: Number(params.amountUsdc.toFixed(2)),
    currency: "NGN",
    asset: "USDC",
    chain: cfg.stellarChainParam,
    rate: snap.rates.offRampRate,
    depositAddress: "PREVIEW — DO NOT SEND REAL USDC",
    payoutBankCode: params.bankCode.trim(),
    payoutBankName: resolvedBankName,
    payoutAccountNumber: acct,
    payoutAccountName:
      "Not checked in this preview — the bank account name is only confirmed when a live order is created",
    referenceId: refId,
    note: snap.statusMessage,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Looks up a live Paj Cash v2 order by ID (`GET /pub/v2/transaction/{id}`).
 */
export async function getPajOrderStatus(orderId: string) {
  return pajFetch<Record<string, unknown>>(
    `/pub/v2/transaction/${encodeURIComponent(orderId.trim())}`,
    { requireKey: true }
  );
}

/**
 * Verifies Paj Cash v2 webhook HMAC-SHA256 signature:
 *   Header `X-PAJ-Timestamp`: Unix seconds
 *   Header `X-PAJ-Signature`: `v1=<hex hmac-sha256 of "${timestamp}.${rawBody}">`
 */
export function verifyPajWebhookSignature(params: {
  rawBody: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  secret?: string;
  maxSkewSeconds?: number;
}): { ok: boolean; reason?: string } {
  const secret = (params.secret ?? getPajConfig().webhookSecret).trim();
  if (!secret) {
    return { ok: false, reason: "PAJ_WEBHOOK_SECRET is not configured" };
  }
  if (!params.timestampHeader || !params.signatureHeader) {
    return { ok: false, reason: "Missing X-PAJ-Timestamp or X-PAJ-Signature header" };
  }

  const ts = Number(params.timestampHeader);
  const nowSecs = Math.floor(Date.now() / 1000);
  const maxSkew = params.maxSkewSeconds ?? 300;
  if (!Number.isFinite(ts) || Math.abs(nowSecs - ts) > maxSkew) {
    return { ok: false, reason: "Webhook timestamp outside allowed replay window" };
  }

  const provided = params.signatureHeader.startsWith("v1=")
    ? params.signatureHeader.slice(3).trim()
    : params.signatureHeader.trim();
  const expected = createHmac("sha256", secret)
    .update(`${params.timestampHeader}.${params.rawBody}`)
    .digest("hex");

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "Invalid webhook HMAC signature" };
  }
  return { ok: true };
}
