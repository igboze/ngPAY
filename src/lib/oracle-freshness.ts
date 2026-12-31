/**
 * ngPAY Orbit — oracle freshness assessment (bug M6).
 *
 * The guard attestation was 47h old and the NGN fallback 4.8h old with
 * no signal consumers could act on. This pure module turns the raw
 * timestamps into an explicit verdict every surface can show:
 *
 *   fresh    — feeds are current; quote normally.
 *   degraded — something is a fallback or ageing (e.g. NGN from the
 *              off-chain spot fallback, or the on-chain guard
 *              attestation is stale while spot feeds are current).
 *              Quotes still work, labelled as a guide.
 *   stale    — a price a quote depends on is too old or missing.
 *              `quoteUsable` is false: refuse/degrade the quote rather
 *              than present a confident number (demo stays usable —
 *              practice payments do not depend on FX quotes).
 *
 * Thresholds: Reflector spot feeds update in minutes, so XLM older
 * than 2h is stale. The NGN off-chain fallback (open.er-api) updates
 * roughly daily, so NGN is degraded after 1h / when not from the
 * on-chain FX oracle, and only stale after 24h. The guard attestation
 * is a safety cross-check, not the quote source: stale after 6h makes
 * the verdict degraded, never blocks a quote by itself.
 */

export type FreshnessVerdict = "fresh" | "degraded" | "stale";

export interface FeedFreshness {
  /** Unix seconds, or null when the source gave no timestamp. */
  timestamp: number | null;
  ageSeconds: number | null;
  stale: boolean;
  verdict: FreshnessVerdict;
}

export interface OracleFreshness {
  verdict: FreshnessVerdict;
  stale: boolean;
  degraded: boolean;
  /** False when a quote would be guessing: refuse or clearly degrade. */
  quoteUsable: boolean;
  /** NGN rate is not from the on-chain FX oracle. */
  ngnIsFallback: boolean;
  /** Plain-English label for the NGN source, safe to show users. */
  ngnSourceLabel: string;
  /** One consumer sentence explaining the current state. */
  consumerMessage: string;
  reasons: string[];
  fx: FeedFreshness;
  crypto: FeedFreshness;
  guard: FeedFreshness;
  thresholds: {
    fxDegradedAfterSeconds: number;
    fxStaleAfterSeconds: number;
    cryptoStaleAfterSeconds: number;
    guardStaleAfterSeconds: number;
  };
  checkedAt: number;
}

export const ORACLE_THRESHOLDS = {
  fxDegradedAfterSeconds: 3600,
  fxStaleAfterSeconds: 24 * 3600,
  cryptoStaleAfterSeconds: 2 * 3600,
  guardStaleAfterSeconds: 6 * 3600,
} as const;

export function formatAge(ageSeconds: number | null): string {
  if (ageSeconds === null || !Number.isFinite(ageSeconds)) return "unknown age";
  if (ageSeconds < 90) return "just now";
  if (ageSeconds < 3600) return `${Math.round(ageSeconds / 60)} min old`;
  if (ageSeconds < 48 * 3600) {
    const h = ageSeconds / 3600;
    return `${h < 10 ? h.toFixed(1) : Math.round(h)}h old`;
  }
  return `${Math.round(ageSeconds / 86400)} days old`;
}

export function assessFeedFreshness(
  timestamp: number | string | null | undefined,
  staleAfterSeconds: number,
  nowMs: number = Date.now()
): FeedFreshness {
  const ts = typeof timestamp === "string" ? Number(timestamp) : timestamp;
  return feed(ts, nowMs, staleAfterSeconds);
}

function feed(
  timestamp: number | null | undefined,
  nowMs: number,
  staleAfterSeconds: number,
  degradedAfterSeconds?: number
): FeedFreshness {
  const ts =
    typeof timestamp === "number" && Number.isFinite(timestamp) && timestamp > 0
      ? timestamp
      : null;
  if (ts === null) {
    return { timestamp: null, ageSeconds: null, stale: true, verdict: "stale" };
  }
  const ageSeconds = Math.max(0, Math.floor(nowMs / 1000 - ts));
  const stale = ageSeconds > staleAfterSeconds;
  const verdict: FreshnessVerdict = stale
    ? "stale"
    : degradedAfterSeconds !== undefined && ageSeconds > degradedAfterSeconds
      ? "degraded"
      : "fresh";
  return { timestamp: ts, ageSeconds, stale, verdict };
}

export interface OracleFreshnessInput {
  fxSource: string;
  fxTimestamp: number | null | undefined;
  cryptoTimestamp: number | null | undefined;
  guardTimestamp: number | string | null | undefined;
  xlmUsd: number | null | undefined;
}

export function assessOracleFreshness(
  input: OracleFreshnessInput,
  nowMs: number = Date.now()
): OracleFreshness {
  const fx = feed(
    input.fxTimestamp,
    nowMs,
    ORACLE_THRESHOLDS.fxStaleAfterSeconds,
    ORACLE_THRESHOLDS.fxDegradedAfterSeconds
  );
  const crypto = feed(input.cryptoTimestamp, nowMs, ORACLE_THRESHOLDS.cryptoStaleAfterSeconds);
  const guardTs =
    typeof input.guardTimestamp === "string"
      ? Number(input.guardTimestamp)
      : input.guardTimestamp;
  const guard = feed(guardTs, nowMs, ORACLE_THRESHOLDS.guardStaleAfterSeconds);

  const ngnIsFallback = input.fxSource !== "reflector_fx_live";
  const ngnSourceLabel =
    input.fxSource === "reflector_fx_live"
      ? "on-chain FX oracle"
      : input.fxSource === "reference_fallback"
        ? "reference rate (live feeds unavailable)"
        : "off-chain spot fallback";

  const reasons: string[] = [];
  if (ngnIsFallback) {
    reasons.push(
      `NGN rate is from the ${ngnSourceLabel}, not the on-chain FX oracle (${formatAge(fx.ageSeconds)}).`
    );
  } else if (fx.verdict === "degraded") {
    reasons.push(`NGN rate is ${formatAge(fx.ageSeconds)}.`);
  }
  if (fx.stale) reasons.push("NGN rate is too old to quote from.");
  if (!input.xlmUsd || input.xlmUsd <= 0) reasons.push("XLM price is unavailable.");
  else if (crypto.stale) reasons.push(`XLM price is ${formatAge(crypto.ageSeconds)}.`);
  if (guard.stale) {
    reasons.push(
      guard.timestamp === null
        ? "The on-chain rate safety check has no current attestation."
        : `The on-chain rate safety check is ${formatAge(guard.ageSeconds)}.`
    );
  }

  const quoteUsable = !fx.stale && !!input.xlmUsd && input.xlmUsd > 0 && !crypto.stale;
  const verdict: FreshnessVerdict = !quoteUsable
    ? "stale"
    : ngnIsFallback || fx.verdict !== "fresh" || guard.stale
      ? "degraded"
      : "fresh";

  const consumerMessage =
    verdict === "fresh"
      ? "Rates are live and double-checked."
      : verdict === "degraded"
        ? `Rates are a guide right now: ${reasons[0] ?? "a feed is ageing."} Practice payments still work — check the rate again before relying on it.`
        : "Rates are too old to quote from right now, so conversions are paused rather than guessed. Practice payments still work.";

  return {
    verdict,
    stale: verdict === "stale",
    degraded: verdict === "degraded",
    quoteUsable,
    ngnIsFallback,
    ngnSourceLabel,
    consumerMessage,
    reasons,
    fx,
    crypto,
    guard,
    thresholds: { ...ORACLE_THRESHOLDS },
    checkedAt: nowMs,
  };
}
