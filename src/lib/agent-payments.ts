/**
 * ngPAY Orbit — agent payments core (x402 + MCP guardrails).
 *
 * TESTNET PROTOTYPE. Pure logic, no imports, so it is unit-testable without
 * secrets or network. Live settlement goes through the Built on Stellar
 * x402 facilitator (OpenZeppelin Relayer) when an API key is configured;
 * otherwise an explicitly-labelled mock verifier is used. Mock receipts are
 * never presented as on-chain settlement.
 *
 * Security model: AI proposes, policy constrains, human owns.
 * - Testnet only: any mainnet/pubnet configuration is refused.
 * - Per-call and daily USD caps, recipient allowlist, confirm threshold.
 * - Replay protection: a payment proof id can unlock a resource once.
 */

export interface AgentPaymentConfig {
  network: string; // must resolve to testnet
  mode: "mock" | "facilitator";
  facilitatorUrl: string;
  facilitatorApiKey: string; // server-only, never logged
  priceUsd: number;
  asset: string; // SEP-41 token contract id (USDC SAC on testnet)
  assetDecimals: number;
  maxPerCallUsd: number;
  maxDailyUsd: number;
  confirmThresholdUsd: number;
  maxBudgetProposalUsd: number; // proposal-only ceiling, separate from payment caps
  allowlistedLinkIds: string[]; // empty = any testnet link
  allowlistedRecipients: string[]; // empty = any
}

export function loadAgentPaymentConfig(
  env: Record<string, string | undefined> = process.env
): AgentPaymentConfig {
  const network = (env.NEXT_PUBLIC_STELLAR_NETWORK || "testnet").toLowerCase();
  const apiKey = (env.X402_FACILITATOR_API_KEY || "").trim();
  const modeEnv = (env.X402_MODE || "").toLowerCase();
  return {
    network,
    mode: modeEnv === "facilitator" || (modeEnv !== "mock" && apiKey)
      ? "facilitator"
      : "mock",
    facilitatorUrl:
      env.X402_FACILITATOR_URL ||
      "https://channels.openzeppelin.com/x402/testnet",
    facilitatorApiKey: apiKey,
    priceUsd: num(env.X402_PRICE_USD, 0.1),
    asset:
      env.X402_ASSET_CONTRACT_ID ||
      env.NEXT_PUBLIC_USDC_SAC_ID ||
      "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    assetDecimals: 7,
    maxPerCallUsd: num(env.AGENT_MAX_PER_CALL_USD, 5),
    maxDailyUsd: num(env.AGENT_MAX_DAILY_USD, 25),
    confirmThresholdUsd: num(env.AGENT_CONFIRM_THRESHOLD_USD, 1),
    maxBudgetProposalUsd: num(env.AGENT_MAX_BUDGET_PROPOSAL_USD, 10_000),
    allowlistedLinkIds: list(env.AGENT_ALLOWLIST_LINK_IDS),
    allowlistedRecipients: list(env.AGENT_ALLOWLIST_RECIPIENTS),
  };
}

function num(v: string | undefined, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : dflt;
}
function list(v: string | undefined): string[] {
  return (v || "").split(",").map((s) => s.trim()).filter(Boolean);
}

export class GuardrailError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Refuse anything that is not Stellar testnet. */
export function assertTestnet(cfg: AgentPaymentConfig): void {
  if (cfg.network !== "testnet") {
    throw new GuardrailError(
      "mainnet_refused",
      "ngPAY agent payments are a Stellar Testnet prototype. Mainnet configuration is refused."
    );
  }
  if (/pubnet|mainnet/i.test(cfg.facilitatorUrl) && !/testnet/i.test(cfg.facilitatorUrl)) {
    throw new GuardrailError(
      "mainnet_refused",
      "Facilitator URL does not look like a testnet endpoint. Refusing."
    );
  }
}

import {
  getAgentStore,
  type AgentStore,
  type ProofReservation,
  type SpendReservation,
} from "./agent-store";

/* ---------------- daily spend ledger ------------------------------------ */
/* Durable via AGENT_STORE KV when bound (src/lib/agent-store.ts); the sync
 * in-process functions below remain for unit tests / pure logic. Handlers
 * MUST use the async store-backed variants. */
const dailySpend = new Map<string, number>(); // yyyy-mm-dd -> USD spent
export function spentTodayUsd(now = new Date()): number {
  return dailySpend.get(now.toISOString().slice(0, 10)) || 0;
}
export function recordSpendUsd(amountUsd: number, now = new Date()): void {
  const k = now.toISOString().slice(0, 10);
  dailySpend.set(k, (dailySpend.get(k) || 0) + amountUsd);
}
export function _resetSpendForTests(): void {
  dailySpend.clear();
}

export interface SpendRequest {
  amountUsd: number;
  linkId?: string;
  recipient?: string;
  humanConfirmed?: boolean;
}

/** Enforce caps / allowlists / confirm threshold. Throws GuardrailError. */
export function checkSpendGuardrails(
  cfg: AgentPaymentConfig,
  req: SpendRequest
): void {
  assertTestnet(cfg);
  if (!Number.isFinite(req.amountUsd) || req.amountUsd <= 0) {
    throw new GuardrailError("invalid_amount", "Amount must be a positive USD value.");
  }
  if (req.amountUsd > cfg.maxPerCallUsd) {
    throw new GuardrailError(
      "per_call_cap",
      `Amount $${req.amountUsd.toFixed(2)} exceeds the per-call agent cap of $${cfg.maxPerCallUsd.toFixed(2)}. A human must raise AGENT_MAX_PER_CALL_USD or pay manually.`
    );
  }
  if (spentTodayUsd() + req.amountUsd > cfg.maxDailyUsd) {
    throw new GuardrailError(
      "daily_cap",
      `Daily agent cap of $${cfg.maxDailyUsd.toFixed(2)} would be exceeded ($${spentTodayUsd().toFixed(2)} already spent today, testnet).`
    );
  }
  if (
    cfg.allowlistedLinkIds.length &&
    req.linkId &&
    !cfg.allowlistedLinkIds.includes(String(req.linkId))
  ) {
    throw new GuardrailError(
      "link_not_allowlisted",
      `Orbit Link #${req.linkId} is not on the agent allowlist.`
    );
  }
  if (
    cfg.allowlistedRecipients.length &&
    req.recipient &&
    !cfg.allowlistedRecipients.includes(req.recipient)
  ) {
    throw new GuardrailError(
      "recipient_not_allowlisted",
      "Recipient is not on the agent allowlist."
    );
  }
  if (req.amountUsd > cfg.confirmThresholdUsd && !req.humanConfirmed) {
    throw new GuardrailError(
      "human_confirmation_required",
      `Amount $${req.amountUsd.toFixed(2)} is above the $${cfg.confirmThresholdUsd.toFixed(2)} confirm threshold. Re-call with humanConfirmed=true only after a human approves this exact payment.`
    );
  }
}

/** Guardrails that do not depend on ledger state (shared by all paths). */
function checkStaticGuardrails(cfg: AgentPaymentConfig, req: SpendRequest): void {
  assertTestnet(cfg);
  if (!Number.isFinite(req.amountUsd) || req.amountUsd <= 0) {
    throw new GuardrailError("invalid_amount", "Amount must be a positive USD value.");
  }
  if (req.amountUsd > cfg.maxPerCallUsd) {
    throw new GuardrailError("per_call_cap", `Amount $${req.amountUsd.toFixed(2)} exceeds the per-call agent cap of $${cfg.maxPerCallUsd.toFixed(2)}. A human must raise AGENT_MAX_PER_CALL_USD or pay manually.`);
  }
  if (cfg.allowlistedLinkIds.length && req.linkId && !cfg.allowlistedLinkIds.includes(String(req.linkId))) {
    throw new GuardrailError("link_not_allowlisted", `Orbit Link #${req.linkId} is not on the agent allowlist.`);
  }
  if (cfg.allowlistedRecipients.length && req.recipient && !cfg.allowlistedRecipients.includes(req.recipient)) {
    throw new GuardrailError("recipient_not_allowlisted", "Recipient is not on the agent allowlist.");
  }
  if (req.amountUsd > cfg.confirmThresholdUsd && !req.humanConfirmed) {
    throw new GuardrailError("human_confirmation_required", `Amount $${req.amountUsd.toFixed(2)} is above the $${cfg.confirmThresholdUsd.toFixed(2)} confirm threshold. Re-call with humanConfirmed=true only after a human approves this exact payment.`);
  }
}

function dailyCapError(cfg: AgentPaymentConfig, spent: number): GuardrailError {
  return new GuardrailError("daily_cap", `Daily agent cap of $${cfg.maxDailyUsd.toFixed(2)} would be exceeded ($${spent.toFixed(2)} already spent or reserved today, testnet).`);
}

/** Store-backed guardrails: daily cap reads the durable spend ledger. */
export async function checkSpendGuardrailsAsync(
  cfg: AgentPaymentConfig,
  req: SpendRequest,
  store: AgentStore = getAgentStore()
): Promise<void> {
  checkStaticGuardrails(cfg, req);
  const spent = await store.spentTodayUsd();
  if (spent + req.amountUsd > cfg.maxDailyUsd) {
    throw dailyCapError(cfg, spent);
  }
}

export async function recordSpendUsdAsync(amountUsd: number, store: AgentStore = getAgentStore()): Promise<void> {
  await store.recordSpendUsd(amountUsd);
}

/* ---------------- reserve → settle → confirm/release ------------------- */
/**
 * A held agent payment: daily-cap headroom (and, for x402, the payment
 * proof) reserved BEFORE settlement. Confirm after settlement succeeds;
 * release on any failure so neither the proof nor the cap headroom is
 * burned by a payment that never landed. Unconfirmed holds expire in
 * the store (default 10 min) if the process dies mid-settlement.
 */
export interface AgentPaymentReservation {
  store: AgentStore;
  spend: SpendReservation;
  proof: ProofReservation | null;
}

export type ReserveAgentPaymentResult =
  | { ok: true; reservation: AgentPaymentReservation }
  | { ok: false; code: "replay_rejected"; error: string };

/**
 * Guardrails + atomic reservation. Throws GuardrailError for static
 * guardrails and the daily cap; returns replay_rejected (spend hold
 * already rolled back) when the proof is already claimed/reserved.
 * The daily-cap check IS the reservation — there is no check-then-record
 * window for concurrent payments to slip through (strictly so on the
 * Durable Object store; best-effort on the KV fallback).
 */
export async function reserveAgentPayment(
  cfg: AgentPaymentConfig,
  req: SpendRequest & { proofId?: string },
  store: AgentStore = getAgentStore()
): Promise<ReserveAgentPaymentResult> {
  checkStaticGuardrails(cfg, req);
  const spend = await store.reserveSpend(req.amountUsd, cfg.maxDailyUsd);
  if (!spend) {
    throw dailyCapError(cfg, await store.spentTodayUsd());
  }
  let proof: ProofReservation | null = null;
  if (req.proofId) {
    proof = await store.reserveProof(req.proofId);
    if (!proof) {
      await store.releaseSpend(spend).catch(() => undefined);
      return {
        ok: false,
        code: "replay_rejected",
        error:
          "This payment proof has already been used. Pay again for another delivery.",
      };
    }
  }
  return { ok: true, reservation: { store, spend, proof } };
}

/**
 * Finalize after settlement succeeds. Idempotent. Best-effort: funds
 * have already moved, so a confirm failure must not fail delivery —
 * it is logged, and the hold's expiry + facilitator replay arbitration
 * bound the risk (docs/threat-model.md §5).
 */
export async function confirmAgentPayment(
  reservation: AgentPaymentReservation
): Promise<void> {
  try {
    await reservation.store.confirmSpend(reservation.spend);
    if (reservation.proof) {
      await reservation.store.confirmProof(reservation.proof);
    }
  } catch (err) {
    console.error(
      "[ngpay] Failed to confirm agent-payment reservation after settlement; hold will expire. Investigate the agent store.",
      err
    );
  }
}

/** Roll back after a failed/abandoned settlement. Best-effort; holds expire. */
export async function releaseAgentPayment(
  reservation: AgentPaymentReservation
): Promise<void> {
  try {
    if (reservation.proof) {
      await reservation.store.releaseProof(reservation.proof);
    }
    await reservation.store.releaseSpend(reservation.spend);
  } catch (err) {
    console.error(
      "[ngpay] Failed to release agent-payment reservation; hold will expire.",
      err
    );
  }
}

/**
 * Guardrails for budget *proposals* (set_budget). A proposal moves no funds —
 * a human executes it in Web/Telegram — so it gets its own ceiling instead of
 * the $5 payment cap, while keeping testnet, allowlist and confirm rules.
 */
export function checkBudgetProposalGuardrails(
  cfg: AgentPaymentConfig,
  req: SpendRequest
): void {
  assertTestnet(cfg);
  if (!Number.isFinite(req.amountUsd) || req.amountUsd <= 0) {
    throw new GuardrailError("invalid_amount", "Weekly budget cap must be a positive USD value.");
  }
  if (req.amountUsd > cfg.maxBudgetProposalUsd) {
    throw new GuardrailError(
      "budget_proposal_cap",
      `Proposed weekly cap $${req.amountUsd.toFixed(2)} exceeds the budget-proposal ceiling of $${cfg.maxBudgetProposalUsd.toFixed(2)}. A human must raise AGENT_MAX_BUDGET_PROPOSAL_USD or set the budget manually.`
    );
  }
  if (
    cfg.allowlistedRecipients.length &&
    req.recipient &&
    !cfg.allowlistedRecipients.includes(req.recipient)
  ) {
    throw new GuardrailError(
      "recipient_not_allowlisted",
      "Recipient is not on the agent allowlist."
    );
  }
  if (req.amountUsd > cfg.confirmThresholdUsd && !req.humanConfirmed) {
    throw new GuardrailError(
      "human_confirmation_required",
      `Proposed weekly cap $${req.amountUsd.toFixed(2)} is above the $${cfg.confirmThresholdUsd.toFixed(2)} confirm threshold. Re-call with humanConfirmed=true only after a human approves this exact budget.`
    );
  }
}

/** Validate quote_fx tool input; throws GuardrailError with a human message. */
export function validateQuoteFxInput(args: Record<string, unknown>): {
  amount: number;
  from: "NGN" | "USD" | "XLM";
} {
  const amount = Number(args.amount);
  const from = String(args.from ?? "").toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new GuardrailError(
      "invalid_quote_input",
      'quote_fx needs a positive numeric amount, e.g. amount=100000, from=NGN.'
    );
  }
  if (from !== "NGN" && from !== "USD" && from !== "XLM") {
    throw new GuardrailError(
      "invalid_quote_input",
      'quote_fx from must be one of NGN, USD, XLM, e.g. amount=100000, from=NGN.'
    );
  }
  return { amount, from };
}

/* ------------------------------ x402 ------------------------------------ */
export interface PaymentRequirements {
  scheme: "exact";
  network: "stellar:testnet";
  amount: string; // atomic units
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra: {
    areFeesSponsored: boolean;
    ngpayLinkId?: string;
    /** Link's CAP-84 W... muxed address (attribution; settlement payTo is the router). */
    ngpayLinkAddress?: string;
    /** How settlement is attributed when payTo is the router contract. */
    ngpaySettlement?: "router_attributed_to_link";
    description: string;
  };
}

export function usdToAtomic(amountUsd: number, decimals = 7): string {
  return BigInt(Math.round(amountUsd * 10 ** decimals)).toString();
}

export function buildPaymentRequirements(
  cfg: AgentPaymentConfig,
  opts: {
    payTo: string;
    linkId?: string;
    linkAddress?: string;
    priceUsd?: number;
    resource: string;
  }
): { x402Version: 2; accepts: PaymentRequirements[]; resource: string; error: string } {
  assertTestnet(cfg);
  const price = opts.priceUsd ?? cfg.priceUsd;
  return {
    x402Version: 2,
    resource: opts.resource,
    error: "Payment required. Sign a Soroban authorization entry for the exact transfer and retry with a PAYMENT-SIGNATURE header.",
    accepts: [
      {
        scheme: "exact",
        network: "stellar:testnet",
        amount: usdToAtomic(price, cfg.assetDecimals),
        asset: cfg.asset,
        payTo: opts.payTo,
        maxTimeoutSeconds: 120,
        extra: {
          areFeesSponsored: true,
          ngpayLinkId: opts.linkId,
          ngpayLinkAddress: opts.linkAddress,
          ngpaySettlement: opts.linkId ? "router_attributed_to_link" : undefined,
          description: opts.linkId
            ? `ngPAY Orbit testnet payment for Orbit Link #${opts.linkId} — $${price.toFixed(2)} (testnet, no real funds). Settles to the ngPAY router contract and is attributed to link #${opts.linkId}; receipt shows the wallet/savings/spend allocation.`
            : `ngPAY Orbit testnet payment — $${price.toFixed(2)} (testnet, no real funds).`,
        },
      },
    ],
  };
}

export function encodeHeader(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64");
}
export function decodeHeader<T>(header: string): T {
  return JSON.parse(Buffer.from(header, "base64").toString("utf8")) as T;
}

/* --------------------------- replay protection --------------------------- */
const usedProofIds = new Set<string>();
export function claimProofId(proofId: string): boolean {
  if (usedProofIds.has(proofId)) return false;
  usedProofIds.add(proofId);
  return true;
}
export function _resetReplayForTests(): void {
  usedProofIds.clear();
}
/** Durable replay claim via AGENT_STORE (KV) with in-process fallback. */
export async function claimProofIdAsync(
  proofId: string,
  store: AgentStore = getAgentStore()
): Promise<boolean> {
  return store.claimProof(proofId);
}

/** Stable id for a payment payload: hash of its canonical JSON (FNV-1a + length; prototype). */
export function proofIdFor(payload: unknown): string {
  const s = JSON.stringify(payload);
  let h1 = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h1 ^= s.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193) >>> 0;
  }
  return `proof-${h1.toString(16)}-${s.length}`;
}

/* ------------------------------ split ----------------------------------- */
export interface SplitBreakdown {
  wallet: number;
  savings: number;
  spend: number;
  total: number;
  bps: { wallet: number; savings: number; spend: number };
}
/** Exact-conservation split in atomic units (largest remainder). */
export function splitAtomic(
  totalAtomic: bigint,
  bps = { wallet: 6000, savings: 2500, spend: 1500 }
): { wallet: bigint; savings: bigint; spend: bigint } {
  if (bps.wallet + bps.savings + bps.spend !== 10_000) {
    throw new GuardrailError("invalid_split", "Split basis points must sum to 10,000.");
  }
  const parts = (["wallet", "savings", "spend"] as const).map((k) => {
    const exact = totalAtomic * BigInt(bps[k]);
    return { k, floor: exact / 10_000n, rem: exact % 10_000n };
  });
  let left = totalAtomic - parts.reduce((a, p) => a + p.floor, 0n);
  for (const p of [...parts].sort((a, b) => (b.rem > a.rem ? 1 : -1))) {
    if (left <= 0n) break;
    p.floor += 1n;
    left -= 1n;
  }
  return {
    wallet: parts[0].floor,
    savings: parts[1].floor,
    spend: parts[2].floor,
  };
}

/* ------------------------- mock verifier -------------------------------- */
export interface MockPaymentPayload {
  mock: true;
  payer: string;
  amount: string; // atomic
  payTo: string;
  nonce: string;
}
export function verifyMockPayment(
  payload: unknown,
  req: PaymentRequirements
): { ok: true; payer: string } {
  const p = payload as Partial<MockPaymentPayload> & {
    payload?: Partial<MockPaymentPayload>;
  };
  const m = (p?.mock ? p : p?.payload) as Partial<MockPaymentPayload> | undefined;
  if (!m || m.mock !== true || !m.payer || !m.nonce) {
    throw new GuardrailError(
      "invalid_mock_payment",
      "Mock mode expects a PAYMENT-SIGNATURE header encoding {mock:true,payer,amount,payTo,nonce}. This is a testnet prototype; no real funds move in mock mode."
    );
  }
  if (m.amount !== req.amount || m.payTo !== req.payTo) {
    throw new GuardrailError(
      "payment_mismatch",
      `Mock payment does not match requirements (expected ${req.amount} atomic to ${req.payTo}).`
    );
  }
  return { ok: true, payer: m.payer };
}

/* ----------------------- facilitator client ----------------------------- */
export interface FacilitatorResult {
  success: boolean;
  transaction?: string;
  network?: string;
  payer?: string;
  errorReason?: string;
}
/**
 * Call the Built on Stellar facilitator /verify then /settle.
 * Docs: https://developers.stellar.org/docs/build/agentic-payments/x402/built-on-stellar
 * Testnet base: https://channels.openzeppelin.com/x402/testnet (API key required).
 */
export async function facilitatorVerifyAndSettle(
  cfg: AgentPaymentConfig,
  paymentPayload: unknown,
  requirements: PaymentRequirements,
  fetchFn: typeof fetch = fetch
): Promise<FacilitatorResult> {
  assertTestnet(cfg);
  if (!cfg.facilitatorApiKey) {
    throw new GuardrailError(
      "facilitator_key_missing",
      "X402_FACILITATOR_API_KEY is not set. Generate a testnet key (see docs/x402-mcp.md) or run X402_MODE=mock."
    );
  }
  const headers = {
    "content-type": "application/json",
    authorization: `Bearer ${cfg.facilitatorApiKey}`,
  };
  const body = JSON.stringify({
    x402Version: 2,
    paymentPayload,
    paymentRequirements: requirements,
  });
  const verify = await fetchFn(`${cfg.facilitatorUrl}/verify`, {
    method: "POST",
    headers,
    body,
  });
  const verifyJson = (await verify.json().catch(() => ({}))) as {
    isValid?: boolean;
    invalidReason?: string;
  };
  if (!verify.ok || verifyJson.isValid === false) {
    return {
      success: false,
      errorReason: verifyJson.invalidReason || `Facilitator verify failed (HTTP ${verify.status}).`,
    };
  }
  const settle = await fetchFn(`${cfg.facilitatorUrl}/settle`, {
    method: "POST",
    headers,
    body,
  });
  const settleJson = (await settle.json().catch(() => ({}))) as FacilitatorResult;
  if (!settle.ok || settleJson.success === false) {
    return {
      success: false,
      errorReason: settleJson.errorReason || `Facilitator settle failed (HTTP ${settle.status}).`,
    };
  }
  return settleJson;
}

export function humanError(err: unknown): { error: string; code: string } {
  if (err instanceof GuardrailError) return { error: err.message, code: err.code };
  return {
    error: "Something went wrong handling the agent payment. No funds were moved. Check server logs and retry.",
    code: "internal_error",
  };
}
