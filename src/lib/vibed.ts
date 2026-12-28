import crypto from "node:crypto";

const VIBED_BASE_URL = "https://vibed.cards/api/v1";

export class VibedApiError extends Error {
  status: number;
  code: string;
  retryAfter?: string | null;

  constructor(status: number, code: string, message: string, retryAfter?: string | null) {
    super(message);
    this.name = "VibedApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export interface VibedPricing {
  currency: string;
  card_issue_usd: number;
  topup_fee_percent: number;
  topup_fixed_fee_usd: number;
  topup_min_usd: number;
  topup_max_usd: number | null;
  close_fee_usd: number;
  examples: Array<{ amount_usd: number; you_pay_usd: number }>;
  online_card: {
    card_issue_usd: number;
    topup_fee_percent: number;
    topup_fixed_fee_usd: number;
    topup_min_usd: number;
    examples: Array<{ amount_usd: number; you_pay_usd: number }>;
  };
}

export interface VibedCard {
  id: string;
  status: string;
  type?: "standard" | "online";
  wallet_method?: "link" | "none";
  first_topup_min_usd?: number;
  client_ref?: string;
  name?: string;
  email?: string;
  last4?: string;
  expiry?: string;
  balance_usd?: number;
  balance_as_of?: string;
  frozen?: boolean;
  activation_pending?: boolean;
  created_at?: string;
  livemode?: boolean;
  // Sensitive reveal fields (never log or persist!)
  number?: string;
  cvv?: string;
  billing_address?: string;
  details_url?: string;
}

export interface VibedTransaction {
  id: string;
  description: string;
  amount_usd: number;
  status: string;
  decline_reason?: string | null;
  date: string;
}

export interface VibedPayment {
  id: string;
  object?: string;
  status: "waiting" | "paid" | "processing" | "completed" | "failed" | "expired" | "underpaid";
  purpose?: "card" | "topup";
  card_type?: "standard" | "online" | null;
  card_id?: string | null;
  client_ref?: string;
  amount_usd: number;
  price_usd?: number;
  fee_usd?: number;
  pay_amount: number;
  pay_currency: string;
  pay_network: string;
  pay_address: string;
  checkout_url: string;
  solana_pay_url?: string;
  received_usdc?: number;
  expires_at?: string;
  error?: string;
  livemode?: boolean;
}

export function getVibedApiKey(): string {
  return (process.env.VIBED_API_KEY || "").trim();
}

export function isVibedConfigured(): boolean {
  const key = getVibedApiKey();
  return key.startsWith("vbd_live_") || key.startsWith("vbd_test_");
}

export function isVibedLiveMode(): boolean {
  return getVibedApiKey().startsWith("vbd_live_");
}

export function isVibedSandboxMode(): boolean {
  const key = getVibedApiKey();
  return key.startsWith("vbd_test_") || key.length === 0;
}

async function vibedFetch<T>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    idempotencyKey?: string;
    requireAuth?: boolean;
  } = {}
): Promise<T> {
  const { method = "GET", body, idempotencyKey, requireAuth = true } = options;
  const apiKey = getVibedApiKey();

  if (requireAuth && !apiKey) {
    throw new VibedApiError(
      503,
      "VIBED_KEY_MISSING",
      "VIBED_API_KEY is not configured. Add a vbd_test_ or vbd_live_ key from vibed.cards/developers to .env."
    );
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (requireAuth && apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method === "POST") {
    headers["Idempotency-Key"] = idempotencyKey || `ngpay-${crypto.randomUUID()}`;
  }

  const res = await fetch(`${VIBED_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    const errObj = (json.error as { code?: string; message?: string } | undefined) ?? {};
    throw new VibedApiError(
      res.status,
      errObj.code || `HTTP_${res.status}`,
      errObj.message || `Vibed API error (${res.status})`,
      res.headers.get("retry-after")
    );
  }

  return json as T;
}

export async function getVibedPricing(): Promise<VibedPricing> {
  try {
    return await vibedFetch<VibedPricing>("/pricing", { requireAuth: false });
  } catch {
    return {
      currency: "USD",
      card_issue_usd: 20.1,
      topup_fee_percent: 3,
      topup_fixed_fee_usd: 0,
      topup_min_usd: 9,
      topup_max_usd: null,
      close_fee_usd: 0,
      examples: [
        { amount_usd: 10, you_pay_usd: 10.3 },
        { amount_usd: 50, you_pay_usd: 51.5 },
        { amount_usd: 100, you_pay_usd: 103 },
      ],
      online_card: {
        card_issue_usd: 10.05,
        topup_fee_percent: 3.8,
        topup_fixed_fee_usd: 0.1,
        topup_min_usd: 5,
        examples: [
          { amount_usd: 10, you_pay_usd: 10.48 },
          { amount_usd: 50, you_pay_usd: 52 },
          { amount_usd: 100, you_pay_usd: 103.9 },
        ],
      },
    };
  }
}

export async function issueVibedCard(params: {
  type?: "standard" | "online";
  email?: string;
  name?: string;
  client_ref: string;
  phone?: string;
  cardholder?: {
    first_name: string;
    last_name: string;
    birth_date: string;
    phone: string;
    country: string;
  };
  idempotencyKey?: string;
}) {
  const { idempotencyKey, ...body } = params;
  return vibedFetch<{
    card: VibedCard;
    charged_usd: number;
    balance_usd: number;
    processing?: boolean;
    livemode?: boolean;
  }>("/cards", { method: "POST", body, idempotencyKey });
}

export async function listVibedCards(clientRef?: string) {
  const qs = clientRef ? `?client_ref=${encodeURIComponent(clientRef)}` : "";
  return vibedFetch<{ data: VibedCard[]; livemode?: boolean }>(`/cards${qs}`);
}

export async function getVibedCard(id: string, reveal = false) {
  const qs = reveal ? "?reveal=true" : "";
  return vibedFetch<VibedCard>(`/cards/${encodeURIComponent(id)}${qs}`);
}

export async function topupVibedCard(
  id: string,
  amount: number,
  idempotencyKey?: string
) {
  return vibedFetch<{
    card_id: string;
    amount_usd: number;
    charged_usd: number;
    status: string;
    balance_usd: number;
    message?: string;
    livemode?: boolean;
  }>(`/cards/${encodeURIComponent(id)}/topup`, {
    method: "POST",
    body: { amount },
    idempotencyKey,
  });
}

export async function getVibedCardTransactions(id: string) {
  return vibedFetch<{
    data: VibedTransaction[];
    stale?: boolean;
    as_of?: string | null;
    livemode?: boolean;
  }>(`/cards/${encodeURIComponent(id)}/transactions`);
}

export async function getVibedCardCodes(id: string) {
  return vibedFetch<{
    codes: Array<{ code: string; kind: string; received_at: string }>;
    wallet_code_status?: string;
    livemode?: boolean;
  }>(`/cards/${encodeURIComponent(id)}/codes`);
}

export async function createVibedWalletCode(id: string, idempotencyKey?: string) {
  return vibedFetch<{
    id: string;
    status: "link" | "manual";
    wallet_link?: string;
    livemode?: boolean;
  }>(`/cards/${encodeURIComponent(id)}/wallet-code`, {
    method: "POST",
    body: {},
    idempotencyKey,
  });
}

export async function freezeVibedCard(id: string, idempotencyKey?: string) {
  return vibedFetch<{ id: string; status: string }>(
    `/cards/${encodeURIComponent(id)}/freeze`,
    { method: "POST", body: {}, idempotencyKey }
  );
}

export async function unfreezeVibedCard(id: string, idempotencyKey?: string) {
  return vibedFetch<{ id: string; status: string }>(
    `/cards/${encodeURIComponent(id)}/unfreeze`,
    { method: "POST", body: {}, idempotencyKey }
  );
}

export async function createVibedPayment(
  params: {
    type: "card" | "topup";
    amount_usd: number;
    card_id?: string;
    card_type?: "standard" | "online";
    client_ref?: string;
    email?: string;
    name?: string;
    phone?: string;
    cardholder?: {
      first_name: string;
      last_name: string;
      birth_date: string;
      phone: string;
      country: string;
    };
  },
  idempotencyKey?: string
) {
  return vibedFetch<VibedPayment>("/payments", {
    method: "POST",
    body: params,
    idempotencyKey,
  });
}

export async function getVibedPayment(id: string) {
  return vibedFetch<VibedPayment>(`/payments/${encodeURIComponent(id)}`);
}

export async function listVibedPayments(limit = 50) {
  return vibedFetch<{ data: VibedPayment[] }>(`/payments?limit=${limit}`);
}

export async function getVibedBalance() {
  return vibedFetch<{ balance_usd: number; livemode?: boolean }>("/balance");
}

export async function getVibedLedger(limit = 100) {
  return vibedFetch<{
    data: Array<{
      id: number;
      type: string;
      amount_usd: number;
      balance_after_usd: number;
      card_id?: string;
      client_ref?: string;
      status: string;
      created_at: string;
    }>;
  }>(`/ledger?limit=${limit}`);
}

// --- Sandbox-only simulation endpoints (vbd_test_ keys) ---

export async function sandboxPayVibedPayment(paymentId: string) {
  return vibedFetch<Record<string, unknown>>(
    `/sandbox/payments/${encodeURIComponent(paymentId)}/pay`,
    { method: "POST", body: {} }
  );
}

export async function sandboxActivateVibedCard(cardId: string) {
  return vibedFetch<Record<string, unknown>>(
    `/sandbox/cards/${encodeURIComponent(cardId)}/activate`,
    { method: "POST", body: {} }
  );
}

export async function sandboxSimulateVibedTransaction(
  cardId: string,
  params: { amount_usd: number; merchant: string; outcome?: "approved" | "declined" }
) {
  return vibedFetch<Record<string, unknown>>(
    `/sandbox/cards/${encodeURIComponent(cardId)}/transactions`,
    { method: "POST", body: params }
  );
}

export async function sandboxResetVibed() {
  return vibedFetch<Record<string, unknown>>("/sandbox/reset", {
    method: "POST",
    body: {},
  });
}
