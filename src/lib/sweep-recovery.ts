/**
 * ngPAY Orbit — sweep recovery for stranded settlements (Stellar Testnet).
 *
 * Problem: x402 facilitator settlement lands in the router contract; the
 * executed split happens in a second, settler-signed `sweep_settlement`
 * call (src/lib/executed-split.ts). If that sweep fails, is unconfirmed,
 * or cannot run because `NGPAY_SETTLER_SECRET` is not configured yet, the
 * settled amount sits in the router. Before this module, the only trace
 * was the receipt wording — nothing persisted, nothing retried.
 *
 * This module persists one recovery record per settlement, keyed by the
 * idempotent `settlementRef`, in the same `AGENT_STORE` Cloudflare KV
 * binding as replay/spend state (src/lib/agent-store.ts), with a labelled
 * in-process memory fallback for local dev (resets on restart, NOT
 * durable — receipts and the admin endpoint say which store is in use).
 *
 * Lifecycle: pending -> recovered (sweep confirmed) | already_swept
 * (contract says this ref was swept before — a terminal success state,
 * not an error). Terminal states are monotonic: a stale write can never
 * regress a recovered record back to pending, and a ref's
 * link/asset/amount binding is immutable (conflicting params are
 * refused, never overwritten).
 *
 * Retry safety: every retry reuses the SAME settlementRef, so the
 * contract's idempotency record makes double-pay impossible; concurrent
 * retries across isolates resolve to one sweep + `already_swept` for the
 * rest. Within one isolate an in-flight guard avoids duplicate work.
 *
 * Recovery entry points:
 * - x402 handler records pending on sweep failure after settlement and
 *   marks recovered/already_swept on success (never blocks delivery).
 * - Bounded opportunistic auto-retry of the oldest pending record on
 *   subsequent paid x402 requests (see maybeAutoRetryOldestPending).
 * - Authenticated admin endpoint POST/GET /api/admin/sweep-recovery
 *   (Bearer NGPAY_ADMIN_API_KEY, fail-closed; src/lib/agent-security.ts),
 *   including explicit-parameter recovery for settlements that predate
 *   record persistence. See docs/x402-mcp.md ("Sweep recovery").
 */
import {
  resolveAgentStoreKvBinding,
  type KvLike,
} from "./agent-store";
import {
  attemptSweepWithSettlementRef,
  deriveSettlementRef,
  isMainnetSweepConfig,
  isSettlerConfigured,
  type ExecutedSplitResult,
  type SweepBreakdownAtomic,
  type SweepInvoker,
} from "./executed-split";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "./stellar-config";

export type SweepRecoveryStatus = "pending" | "recovered" | "already_swept";

export interface SweepRecoveryParams {
  settlementRef: string; // 64-char lowercase hex
  linkId: string; // destination link swept to (numeric string)
  /** Rescue only: link the settlement was originally attributed to. */
  originalLinkId?: string | null;
  asset: string; // SEP-41 contract id, C...
  amountAtomic: string; // positive integer string
  settlementTxHash: string | null;
  routerContractId: string;
}

export interface SweepRecoveryRecord extends SweepRecoveryParams {
  status: SweepRecoveryStatus;
  /** How the record first appeared. */
  origin: "x402" | "admin_explicit" | "admin_retry" | "admin_rescue";
  /** Sweep attempts that actually reached the invoker (config refusals don't count). */
  attempts: number;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  lastAttemptAt: string | null;
  /** Last ExecutedSplitResult reason, e.g. sweep_failed. */
  lastReason: string | null;
  /** Safe, generic detail (never raw RPC material, never secrets). */
  lastDetail: string | null;
  sweepTxHash: string | null;
  sweepExplorerUrl: string | null;
  breakdown: SweepBreakdownAtomic | null;
  recoveredAt: string | null;
}

export class SweepRecoveryValidationError extends Error {
  readonly code = "invalid_recovery_params";
}
export class SweepRecoveryConflictError extends Error {
  readonly code = "recovery_params_conflict";
  constructor(
    message: string,
    readonly existing: SweepRecoveryRecord
  ) {
    super(message);
  }
}

/* ------------------------------ validation ------------------------------ */

const HEX64 = /^[0-9a-fA-F]{64}$/;
const CONTRACT_ID = /^C[A-Z2-7]{55}$/;
const I128_MAX = (1n << 127n) - 1n;

function fail(message: string): never {
  throw new SweepRecoveryValidationError(message);
}

/**
 * Validate explicit recovery parameters (admin endpoint / stored record).
 * Strict on purpose: these params direct a settler sweep of router funds
 * to a link's destinations, so anything malformed is refused up front.
 */
export function parseSweepRecoveryParams(input: unknown): SweepRecoveryParams {
  if (!input || typeof input !== "object") fail("Recovery parameters must be an object.");
  const v = input as Record<string, unknown>;

  const settlementRef = String(v.settlementRef ?? "").trim().toLowerCase();
  if (!HEX64.test(settlementRef)) {
    fail("settlementRef must be 64 hex characters (32 bytes).");
  }

  const linkRaw = v.linkId;
  const linkId =
    typeof linkRaw === "number" && Number.isSafeInteger(linkRaw)
      ? String(linkRaw)
      : String(linkRaw ?? "").trim();
  if (!/^\d+$/.test(linkId) || BigInt(linkId) <= 0n) {
    fail("linkId must be a positive integer.");
  }

  const asset = String(v.asset ?? "").trim();
  if (!CONTRACT_ID.test(asset)) {
    fail("asset must be a Stellar contract id (C..., 56 characters).");
  }

  const amountAtomic = String(v.amountAtomic ?? "").trim();
  if (!/^\d+$/.test(amountAtomic)) {
    fail("amountAtomic must be a positive integer string (atomic units).");
  }
  const amount = BigInt(amountAtomic);
  if (amount <= 0n || amount > I128_MAX) {
    fail("amountAtomic must be > 0 and within i128 range.");
  }

  let settlementTxHash: string | null = null;
  if (v.settlementTxHash !== undefined && v.settlementTxHash !== null && v.settlementTxHash !== "") {
    settlementTxHash = String(v.settlementTxHash).trim().toLowerCase();
    if (!HEX64.test(settlementTxHash)) {
      fail("settlementTxHash must be 64 hex characters when provided.");
    }
  }

  const routerContractId = String(
    v.routerContractId ?? STELLAR_CONFIG.contracts.router
  ).trim();
  if (!CONTRACT_ID.test(routerContractId)) {
    fail("routerContractId must be a Stellar contract id (C..., 56 characters).");
  }

  return { settlementRef, linkId, asset, amountAtomic, settlementTxHash, routerContractId };
}

/** Params equality for the immutable-binding rule (tx hash may be filled in later). */
function sameBinding(a: SweepRecoveryParams, b: SweepRecoveryParams): boolean {
  return (
    a.settlementRef === b.settlementRef &&
    a.linkId === b.linkId &&
    a.asset === b.asset &&
    a.amountAtomic === b.amountAtomic &&
    a.routerContractId === b.routerContractId &&
    (a.originalLinkId ?? null) === (b.originalLinkId ?? null)
  );
}

/* --------------------------------- store -------------------------------- */

export interface SweepRecoveryStore {
  kind: "kv" | "memory";
  get(settlementRef: string): Promise<SweepRecoveryRecord | null>;
  /**
   * Persist a record. Guards (both backends): a ref's binding is
   * immutable (conflict throws) and terminal status never regresses to
   * pending (the existing terminal record is kept and returned).
   */
  put(record: SweepRecoveryRecord): Promise<SweepRecoveryRecord>;
  /** Oldest first (retry order). */
  list(opts?: {
    status?: SweepRecoveryStatus;
    limit?: number;
  }): Promise<SweepRecoveryRecord[]>;
}

const KEY_PREFIX = "sweep-recovery:";
const INDEX_KEY = "sweep-recovery-index";
/** Terminal records are audit trail; pending records never expire. */
const TERMINAL_TTL_SECONDS = 90 * 24 * 3600;

function isRecordShape(v: unknown): v is SweepRecoveryRecord {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.settlementRef === "string" &&
    HEX64.test(r.settlementRef) &&
    (r.status === "pending" || r.status === "recovered" || r.status === "already_swept") &&
    typeof r.linkId === "string" &&
    typeof r.asset === "string" &&
    typeof r.amountAtomic === "string" &&
    typeof r.createdAt === "string"
  );
}

function parseRecord(raw: string | null): SweepRecoveryRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return isRecordShape(v) ? v : null;
  } catch {
    return null;
  }
}

const clone = (r: SweepRecoveryRecord): SweepRecoveryRecord =>
  JSON.parse(JSON.stringify(r)) as SweepRecoveryRecord;

function sortOldestFirst(records: SweepRecoveryRecord[]): SweepRecoveryRecord[] {
  return records.sort(
    (a, b) =>
      a.createdAt.localeCompare(b.createdAt) ||
      a.settlementRef.localeCompare(b.settlementRef)
  );
}

/**
 * Shared put guards. Returns the record to store, or the existing
 * terminal record when a pending write would regress it.
 */
function guardPut(
  existing: SweepRecoveryRecord | null,
  next: SweepRecoveryRecord
): SweepRecoveryRecord {
  if (!existing) return next;
  if (!sameBinding(existing, next)) {
    throw new SweepRecoveryConflictError(
      `settlementRef ${next.settlementRef} is already bound to link ${existing.linkId}, asset ${existing.asset}, amount ${existing.amountAtomic} on router ${existing.routerContractId}; refusing to rebind it to link ${next.linkId}, asset ${next.asset}, amount ${next.amountAtomic}.`,
      existing
    );
  }
  if (existing.status !== "pending" && next.status === "pending") {
    return existing; // terminal is monotonic
  }
  // Preserve first-seen facts a later write may not know.
  return {
    ...next,
    origin: existing.origin,
    createdAt: existing.createdAt,
    settlementTxHash: next.settlementTxHash ?? existing.settlementTxHash,
    attempts: Math.max(existing.attempts, next.attempts),
  };
}

export function createKvSweepRecoveryStore(kv: KvLike): SweepRecoveryStore {
  const canList = typeof kv.list === "function";
  const keyFor = (ref: string) => `${KEY_PREFIX}${ref}`;

  async function readIndex(): Promise<string[]> {
    try {
      const v = JSON.parse((await kv.get(INDEX_KEY)) || "[]") as unknown;
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }

  const store: SweepRecoveryStore = {
    kind: "kv",
    async get(settlementRef) {
      return parseRecord(await kv.get(keyFor(settlementRef.toLowerCase())));
    },
    async put(record) {
      const existing = await store.get(record.settlementRef);
      const toStore = guardPut(existing, record);
      if (existing && toStore === existing) return existing;
      await kv.put(
        keyFor(toStore.settlementRef),
        JSON.stringify(toStore),
        // Pending = stranded funds: no TTL, the record must not silently
        // expire. Terminal records self-clean after 90 days.
        toStore.status === "pending"
          ? undefined
          : { expirationTtl: TERMINAL_TTL_SECONDS }
      );
      if (!canList) {
        // Degraded no-list fallback: maintain a ref index so listing and
        // retry-all still work. Read-modify-write can race across
        // isolates (a ref may miss the index); the record itself is
        // still directly addressable by settlementRef.
        const index = await readIndex();
        if (!index.includes(toStore.settlementRef)) {
          index.push(toStore.settlementRef);
          await kv.put(INDEX_KEY, JSON.stringify(index));
        }
      }
      return toStore;
    },
    async list(opts = {}) {
      const limit = Math.max(1, Math.min(opts.limit ?? 100, 500));
      let refs: string[];
      if (canList) {
        const { keys } = await kv.list!({ prefix: KEY_PREFIX });
        refs = keys
          .map((k) => k.name.slice(KEY_PREFIX.length))
          .filter((ref) => HEX64.test(ref));
      } else {
        refs = await readIndex();
      }
      const records: SweepRecoveryRecord[] = [];
      for (const ref of refs) {
        const rec = await store.get(ref);
        if (rec && (!opts.status || rec.status === opts.status)) records.push(rec);
      }
      return sortOldestFirst(records).slice(0, limit);
    },
  };
  return store;
}

export function createMemorySweepRecoveryStore(): SweepRecoveryStore {
  const records = new Map<string, SweepRecoveryRecord>();
  return {
    kind: "memory",
    async get(settlementRef) {
      const r = records.get(settlementRef.toLowerCase());
      return r ? clone(r) : null;
    },
    async put(record) {
      const existing = records.get(record.settlementRef) ?? null;
      const toStore = guardPut(existing ? clone(existing) : null, clone(record));
      records.set(toStore.settlementRef, clone(toStore));
      return clone(toStore);
    },
    async list(opts = {}) {
      const limit = Math.max(1, Math.min(opts.limit ?? 100, 500));
      const all = [...records.values()]
        .filter((r) => !opts.status || r.status === opts.status)
        .map(clone);
      return sortOldestFirst(all).slice(0, limit);
    },
  };
}

let cachedStore: SweepRecoveryStore | null = null;
let warnedMemory = false;

/** Singleton: AGENT_STORE KV when bound, else labelled memory fallback. */
export function getSweepRecoveryStore(): SweepRecoveryStore {
  if (cachedStore) return cachedStore;
  const kv = resolveAgentStoreKvBinding();
  if (kv) {
    cachedStore = createKvSweepRecoveryStore(kv);
  } else {
    if (!warnedMemory) {
      warnedMemory = true;
      console.warn(
        "[ngpay] AGENT_STORE KV binding not found — sweep recovery records are IN-PROCESS ONLY (memory fallback: resets on restart, not shared across isolates, NOT durable). Bind AGENT_STORE KV before relying on recovery records. See docs/x402-mcp.md."
      );
    }
    cachedStore = createMemorySweepRecoveryStore();
  }
  return cachedStore;
}

export function _setSweepRecoveryStoreForTests(
  store: SweepRecoveryStore | null
): void {
  cachedStore = store;
}

/* ------------------------------- lifecycle ------------------------------ */

function newRecord(
  params: SweepRecoveryParams,
  origin: SweepRecoveryRecord["origin"],
  now: Date
): SweepRecoveryRecord {
  const iso = now.toISOString();
  return {
    ...params,
    status: "pending",
    origin,
    attempts: 0,
    createdAt: iso,
    updatedAt: iso,
    lastAttemptAt: null,
    lastReason: null,
    lastDetail: null,
    sweepTxHash: null,
    sweepExplorerUrl: null,
    breakdown: null,
    recoveredAt: null,
  };
}

/**
 * Ensure a pending record exists for these params (explicit admin record /
 * pre-retry). Existing terminal records are returned unchanged; existing
 * pending records keep their attempt history. Conflicting bindings throw
 * SweepRecoveryConflictError — a ref can never be rebound.
 */
export async function ensurePendingSweepRecord(
  store: SweepRecoveryStore,
  params: SweepRecoveryParams,
  opts: { origin?: SweepRecoveryRecord["origin"]; now?: Date } = {}
): Promise<{ record: SweepRecoveryRecord; created: boolean }> {
  const now = opts.now ?? new Date();
  const existing = await store.get(params.settlementRef);
  if (existing) {
    if (!sameBinding(existing, params)) {
      // Route through put's guard for the canonical conflict error.
      await store.put({ ...existing, ...params, status: "pending" });
    }
    if (existing.status === "pending" && !existing.settlementTxHash && params.settlementTxHash) {
      const filled = await store.put({
        ...existing,
        settlementTxHash: params.settlementTxHash,
        updatedAt: now.toISOString(),
      });
      return { record: filled, created: false };
    }
    return { record: existing, created: false };
  }
  const record = await store.put(
    newRecord(params, opts.origin ?? "admin_explicit", now)
  );
  return { record, created: true };
}

/** Reasons that mean the invoker was actually called (attempt counts). */
const INVOKER_REASONS = new Set([
  "sweep_failed",
  "sweep_unconfirmed",
  "already_swept",
]);

/**
 * Fold one ExecutedSplitResult into the record lifecycle. Used by the
 * x402 handler after settlement and by retry. Returns the stored record,
 * or null when the result is not recordable (mock / no link / missing tx
 * / mainnet refusal — no sweepable stranded settlement to track).
 */
export async function recordSweepOutcome(
  store: SweepRecoveryStore,
  params: SweepRecoveryParams,
  result: ExecutedSplitResult,
  opts: { origin?: SweepRecoveryRecord["origin"]; now?: Date } = {}
): Promise<SweepRecoveryRecord | null> {
  const now = opts.now ?? new Date();
  const iso = now.toISOString();
  const existing = await store.get(params.settlementRef);
  const base = existing ?? newRecord(params, opts.origin ?? "x402", now);
  if (existing && !sameBinding(existing, params)) {
    await store.put({ ...existing, ...params, status: "pending" }); // throws conflict
  }
  // Terminal records are final; a repeated outcome changes nothing.
  if (existing && existing.status !== "pending") return existing;

  if (result.executed) {
    return store.put({
      ...base,
      settlementTxHash: params.settlementTxHash ?? base.settlementTxHash,
      status: "recovered",
      attempts: base.attempts + 1,
      updatedAt: iso,
      lastAttemptAt: iso,
      lastReason: "executed_split",
      lastDetail: "Sweep confirmed on-chain; split executed to the link destinations.",
      sweepTxHash: result.sweepTxHash,
      sweepExplorerUrl: result.sweepExplorerUrl,
      breakdown: result.breakdown,
      recoveredAt: iso,
    });
  }

  switch (result.reason) {
    case "already_swept":
      return store.put({
        ...base,
        settlementTxHash: params.settlementTxHash ?? base.settlementTxHash,
        status: "already_swept",
        attempts: base.attempts + 1,
        updatedAt: iso,
        lastAttemptAt: iso,
        lastReason: result.reason,
        lastDetail: result.detail.slice(0, 300),
        recoveredAt: iso,
      });
    case "settler_not_configured":
    case "sweep_failed":
    case "sweep_unconfirmed": {
      const reachedInvoker = INVOKER_REASONS.has(result.reason);
      return store.put({
        ...base,
        settlementTxHash: params.settlementTxHash ?? base.settlementTxHash,
        status: "pending",
        attempts: base.attempts + (reachedInvoker ? 1 : 0),
        updatedAt: iso,
        lastAttemptAt: reachedInvoker ? iso : base.lastAttemptAt,
        lastReason: result.reason,
        lastDetail: result.detail.slice(0, 300),
        sweepTxHash: result.sweepTxHash ?? base.sweepTxHash,
        sweepExplorerUrl: result.sweepExplorerUrl ?? base.sweepExplorerUrl,
      });
    }
    default:
      // mock_mode / no_link / missing_settlement_tx / mainnet_refused:
      // nothing sweepable to persist (see docs/x402-mcp.md).
      return null;
  }
}

/**
 * Handler-facing wrapper: derive params from a settled x402 payment and
 * record the outcome. NEVER throws — recovery bookkeeping must not block
 * delivery of an already-paid resource. Returns what the receipt may
 * honestly claim about recording (including memory-fallback labelling).
 */
export async function recordSweepOutcomeSafe(input: {
  store?: SweepRecoveryStore;
  mode: "mock" | "facilitator";
  linkId?: string | null;
  asset: string;
  amountAtomic: string;
  settlementTxHash: string | null;
  routerContractId?: string;
  result: ExecutedSplitResult;
  now?: Date;
}): Promise<{
  recorded: boolean;
  status: SweepRecoveryStatus | null;
  settlementRef: string | null;
  storeKind: "kv" | "memory";
  durable: boolean;
}> {
  const store = input.store ?? getSweepRecoveryStore();
  const fallback = {
    recorded: false,
    status: null,
    settlementRef: null,
    storeKind: store.kind,
    durable: store.kind === "kv",
  } as const;
  try {
    if (input.mode !== "facilitator" || !input.linkId || !input.settlementTxHash) {
      return { ...fallback };
    }
    const routerContractId =
      input.routerContractId || STELLAR_CONFIG.contracts.router;
    // settler_not_configured results carry no ref; derive it here so the
    // stranded settlement is recoverable once the secret is set.
    const settlementRef =
      (!input.result.executed && input.result.settlementRef) ||
      (input.result.executed ? input.result.settlementRef : null) ||
      deriveSettlementRef({
        settlementTxHash: input.settlementTxHash,
        linkId: input.linkId,
        asset: input.asset,
        amountAtomic: input.amountAtomic,
        routerContractId,
      });
    const params = parseSweepRecoveryParams({
      settlementRef,
      linkId: input.linkId,
      asset: input.asset,
      amountAtomic: input.amountAtomic,
      settlementTxHash: input.settlementTxHash,
      routerContractId,
    });
    const record = await recordSweepOutcome(store, params, input.result, {
      origin: "x402",
      now: input.now,
    });
    if (!record) return { ...fallback, settlementRef };
    return {
      recorded: true,
      status: record.status,
      settlementRef: record.settlementRef,
      storeKind: store.kind,
      durable: store.kind === "kv",
    };
  } catch (err) {
    console.error(
      `[ngpay] sweep recovery recording failed (delivery unaffected): ${
        err instanceof Error ? err.message.slice(0, 300) : "unknown error"
      }`
    );
    return { ...fallback };
  }
}

/* --------------------------------- retry -------------------------------- */

export interface SweepRetryOutcome {
  record: SweepRecoveryRecord;
  /** True only when this retry's sweep tx confirmed. */
  executed: boolean;
  /** True when the record is in a terminal success state after this call. */
  terminal: boolean;
  reason: string;
  detail: string;
  sweepTxHash: string | null;
  sweepExplorerUrl: string | null;
  breakdown: SweepBreakdownAtomic | null;
  /** Set when no sweep was attempted (already terminal / in-flight). */
  skipped?: "already_terminal" | "in_flight";
}

const inFlight = new Set<string>();

function outcomeFromRecord(
  record: SweepRecoveryRecord,
  extra: Partial<SweepRetryOutcome> = {}
): SweepRetryOutcome {
  return {
    record,
    executed: false,
    terminal: record.status !== "pending",
    reason: record.lastReason ?? record.status,
    detail: record.lastDetail ?? "",
    sweepTxHash: record.sweepTxHash,
    sweepExplorerUrl:
      record.sweepExplorerUrl ??
      (record.sweepTxHash ? stellarExpertTxUrl(record.sweepTxHash) : null),
    breakdown: record.breakdown,
    ...extra,
  };
}

/**
 * Retry one pending record with its SAME settlementRef (idempotent).
 * Terminal records return immediately as success state without invoking.
 * Config refusals (settler unset / mainnet) leave the record pending and
 * do not consume an attempt. Never throws for sweep failures; validation
 * and binding conflicts do throw (caller error).
 */
export async function retrySweepRecovery(
  store: SweepRecoveryStore,
  params: SweepRecoveryParams,
  deps: {
    env?: Record<string, string | undefined>;
    invoke?: SweepInvoker;
    splitBps?: { wallet: number; savings: number; spend: number };
    origin?: SweepRecoveryRecord["origin"];
    now?: Date;
  } = {}
): Promise<SweepRetryOutcome> {
  const { record } = await ensurePendingSweepRecord(store, params, {
    origin: deps.origin ?? "admin_retry",
    now: deps.now,
  });
  if (record.status !== "pending") {
    return outcomeFromRecord(record, {
      skipped: "already_terminal",
      reason: record.status,
      detail:
        record.status === "recovered"
          ? "Already recovered; sweep was confirmed earlier. No new sweep attempted."
          : "Already swept on-chain (idempotency reference recorded). No new sweep attempted.",
    });
  }
  if (inFlight.has(record.settlementRef)) {
    return outcomeFromRecord(record, {
      skipped: "in_flight",
      reason: "in_flight",
      detail:
        "A retry for this settlement is already in flight in this isolate; not starting a duplicate. Cross-isolate duplicates are safe on-chain (already_swept).",
    });
  }
  inFlight.add(record.settlementRef);
  try {
    const result = await attemptSweepWithSettlementRef({
      linkId: record.linkId,
      asset: record.asset,
      amountAtomic: record.amountAtomic,
      settlementRef: record.settlementRef,
      splitBps: deps.splitBps,
      routerContractId: record.routerContractId,
      env: deps.env,
      invoke: deps.invoke,
    });
    const updated =
      (await recordSweepOutcome(store, record, result, { now: deps.now })) ??
      record;
    if (result.executed) {
      return outcomeFromRecord(updated, {
        executed: true,
        reason: "executed_split",
        detail: "Sweep confirmed on-chain; split executed to the link destinations.",
        sweepTxHash: result.sweepTxHash,
        sweepExplorerUrl: result.sweepExplorerUrl,
        breakdown: result.breakdown,
      });
    }
    return outcomeFromRecord(updated, {
      reason: result.reason,
      detail: result.detail,
      sweepTxHash: result.sweepTxHash ?? updated.sweepTxHash,
      sweepExplorerUrl: result.sweepExplorerUrl ?? updated.sweepExplorerUrl,
    });
  } finally {
    inFlight.delete(record.settlementRef);
  }
}

/** Retry the oldest pending records, bounded. Sequential on purpose. */
export async function retryPendingSweeps(
  store: SweepRecoveryStore,
  deps: {
    limit?: number;
    env?: Record<string, string | undefined>;
    invoke?: SweepInvoker;
    now?: Date;
  } = {}
): Promise<SweepRetryOutcome[]> {
  const limit = Math.max(1, Math.min(deps.limit ?? 5, 10));
  const pending = await store.list({ status: "pending", limit });
  const outcomes: SweepRetryOutcome[] = [];
  for (const record of pending) {
    outcomes.push(
      await retrySweepRecovery(store, record, {
        env: deps.env,
        invoke: deps.invoke,
        origin: "admin_retry",
        now: deps.now,
      })
    );
  }
  return outcomes;
}

/* --------------------------- opportunistic retry ------------------------ */

export const AUTO_RETRY_MAX_ATTEMPTS = 10;
export const AUTO_RETRY_COOLDOWN_MS = 60_000;

/**
 * Bounded automatic retry, called by the x402 handler after a paid
 * request's own sweep handling: attempt at most ONE record — the oldest
 * pending one (excluding the current settlement) — and only when the
 * settler is configured, the record is past its cooldown, and it has not
 * exhausted AUTO_RETRY_MAX_ATTEMPTS (a permanently failing record, e.g.
 * asset mismatch, must not burn a sweep attempt on every payment;
 * admin retry remains unlimited and explicit). Disable with
 * SWEEP_RECOVERY_AUTO_RETRY=false.
 *
 * Safety: same-ref idempotency makes this safe under concurrency;
 * failure NEVER propagates to the current request (caught here). The
 * honest cost is latency: a retry that reaches the invoker adds its
 * submit/poll time to the current paid request. That is why it is one
 * record, cooldown-gated, and only after settlement — unpaid 402
 * challenges never trigger it. The admin endpoint is the primary,
 * operator-driven recovery path; this is opportunistic healing.
 */
export async function maybeAutoRetryOldestPending(deps: {
  store?: SweepRecoveryStore;
  env?: Record<string, string | undefined>;
  invoke?: SweepInvoker;
  excludeSettlementRef?: string | null;
  now?: Date;
}): Promise<SweepRetryOutcome | null> {
  try {
    const env = deps.env ?? process.env;
    if ((env.SWEEP_RECOVERY_AUTO_RETRY || "").toLowerCase() === "false") return null;
    if (isMainnetSweepConfig(env) || !isSettlerConfigured(env)) return null;
    const store = deps.store ?? getSweepRecoveryStore();
    const now = deps.now ?? new Date();
    const pending = await store.list({ status: "pending", limit: 50 });
    const candidate = pending.find(
      (r) =>
        r.settlementRef !== deps.excludeSettlementRef &&
        r.attempts < AUTO_RETRY_MAX_ATTEMPTS &&
        !inFlight.has(r.settlementRef) &&
        (!r.lastAttemptAt ||
          now.getTime() - Date.parse(r.lastAttemptAt) >= AUTO_RETRY_COOLDOWN_MS)
    );
    if (!candidate) return null;
    return await retrySweepRecovery(store, candidate, {
      env,
      invoke: deps.invoke,
      origin: "admin_retry",
      now,
    });
  } catch (err) {
    console.error(
      `[ngpay] opportunistic sweep auto-retry failed (current request unaffected): ${
        err instanceof Error ? err.message.slice(0, 300) : "unknown error"
      }`
    );
    return null;
  }
}

/* --------------------- mismatched-asset rescue ---------------------- */

/**
 * Rescue for settlements attributed to a link whose registered asset
 * differs from the settled asset (e.g. USDC settled for XLM link 1001):
 * `sweep_settlement` against the original link reverts AssetMismatch, so
 * the amount strands in the router.
 *
 * Design choice (no contract change / no router redeploy): rescue reuses
 * the existing settler-authorized, idempotent `sweep_settlement`, aimed
 * at a *destination* link whose registered asset matches the settled
 * asset (e.g. USDC link 1002). Safety bounds:
 * - Dual authorization: admin Bearer key (route) + settler secret (signs).
 * - The settlementRef is derived server-side from the ORIGINAL binding
 *   (settlement tx + original link + asset + amount + router), never
 *   supplied by the caller, so a rescue consumes exactly that
 *   settlement's idempotency slot — replay/already-rescued is terminal.
 * - On-chain link verification before any sweep: original link asset
 *   must differ from the settled asset (a real mismatch), destination
 *   link asset must equal it, both links active. Funds can only land in
 *   the destination link's configured wallet/savings/spend, never an
 *   arbitrary address; amount is capped by the router balance on-chain.
 * - Refund-to-payer was rejected: the payer is not reliably attributable
 *   from facilitator settlement alone, and an arbitrary-address payout
 *   would widen the drain surface. Destination-link rescue keeps the
 *   existing blast-radius bound. Trust assumption (unchanged from sweep):
 *   the operator/settler is trusted that the settlement really landed;
 *   the record + tx hash make every rescue auditable.
 */
export interface RescueParams {
  originalLinkId: string;
  destinationLinkId: string;
  asset: string;
  amountAtomic: string;
  settlementTxHash: string;
  routerContractId: string;
}

export interface RescueLinkInfo {
  asset: string;
  active: boolean;
  splitBps?: { wallet: number; savings: number; spend: number };
}

export function parseRescueParams(input: unknown): RescueParams {
  if (!input || typeof input !== "object") fail("Rescue parameters must be an object.");
  const v = input as Record<string, unknown>;
  const id = (raw: unknown, name: string): string => {
    const s =
      typeof raw === "number" && Number.isSafeInteger(raw)
        ? String(raw)
        : String(raw ?? "").trim();
    if (!/^\d+$/.test(s) || BigInt(s) <= 0n) fail(`${name} must be a positive integer.`);
    return s;
  };
  const originalLinkId = id(v.originalLinkId, "originalLinkId");
  const destinationLinkId = id(v.destinationLinkId, "destinationLinkId");
  if (originalLinkId === destinationLinkId) {
    fail("destinationLinkId must differ from originalLinkId; use action \"recover\" for same-link recovery.");
  }
  const asset = String(v.asset ?? "").trim();
  if (!CONTRACT_ID.test(asset)) fail("asset must be a Stellar contract id (C..., 56 characters).");
  const amountAtomic = String(v.amountAtomic ?? "").trim();
  if (!/^\d+$/.test(amountAtomic) || BigInt(amountAtomic) <= 0n || BigInt(amountAtomic) > I128_MAX) {
    fail("amountAtomic must be a positive integer string within i128 range.");
  }
  const settlementTxHash = String(v.settlementTxHash ?? "").trim().toLowerCase();
  if (!HEX64.test(settlementTxHash)) {
    fail("settlementTxHash is required (64 hex) — rescue must bind to the original settlement.");
  }
  const routerContractId = String(v.routerContractId ?? STELLAR_CONFIG.contracts.router).trim();
  if (!CONTRACT_ID.test(routerContractId)) fail("routerContractId must be a Stellar contract id.");
  return { originalLinkId, destinationLinkId, asset, amountAtomic, settlementTxHash, routerContractId };
}

/** Pure mismatch gate, unit-tested: throws validation error if not a real mismatch. */
export function assertRescueMismatch(
  params: RescueParams,
  original: RescueLinkInfo,
  destination: RescueLinkInfo
): void {
  if (!original.active) fail(`Original link ${params.originalLinkId} is inactive.`);
  if (!destination.active) fail(`Destination link ${params.destinationLinkId} is inactive.`);
  if (original.asset === params.asset) {
    fail(
      `Original link ${params.originalLinkId} already matches the settled asset; this is not a mismatch — use action "recover".`
    );
  }
  if (destination.asset !== params.asset) {
    fail(
      `Destination link ${params.destinationLinkId} asset does not match the settled asset; rescue would revert AssetMismatch.`
    );
  }
}

export async function rescueMismatchedSettlement(
  store: SweepRecoveryStore,
  params: RescueParams,
  deps: {
    getLink: (linkId: string) => Promise<RescueLinkInfo>;
    env?: Record<string, string | undefined>;
    invoke?: SweepInvoker;
    now?: Date;
  }
): Promise<SweepRetryOutcome> {
  const [original, destination] = await Promise.all([
    deps.getLink(params.originalLinkId),
    deps.getLink(params.destinationLinkId),
  ]);
  assertRescueMismatch(params, original, destination);
  const settlementRef = deriveSettlementRef({
    settlementTxHash: params.settlementTxHash,
    linkId: params.originalLinkId,
    asset: params.asset,
    amountAtomic: params.amountAtomic,
    routerContractId: params.routerContractId,
  });
  return retrySweepRecovery(
    store,
    {
      settlementRef,
      linkId: params.destinationLinkId,
      originalLinkId: params.originalLinkId,
      asset: params.asset,
      amountAtomic: params.amountAtomic,
      settlementTxHash: params.settlementTxHash,
      routerContractId: params.routerContractId,
    },
    { origin: "admin_rescue", env: deps.env, invoke: deps.invoke, splitBps: destination.splitBps, now: deps.now }
  );
}
