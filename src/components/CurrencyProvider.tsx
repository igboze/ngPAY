"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { formatNgn, formatUsd } from "@/lib/format";

export type FiatCurrency = "NGN" | "USD";

interface CurrencyState {
  currency: FiatCurrency;
  setCurrency: (c: FiatCurrency) => void;
  ngnPerUsd: number;
  xlmUsd: number;
  xlmSpreadBps: number | null;
  eurSpreadBps: number | null;
  rateSource: string;
  /** Oracle freshness verdict (bug M6): fresh | degraded | stale. */
  rateVerdict: "fresh" | "degraded" | "stale" | "loading";
  /** False when rates are too old to quote from. */
  rateQuoteUsable: boolean;
  /** Consumer sentence about rate freshness, or null when fresh. */
  rateFreshnessMessage: string | null;
  /** NGN rate is from a fallback source, not the on-chain FX oracle. */
  rateIsFallback: boolean;
  rateAgeSeconds: number | null;
  rateLoaded: boolean;
  /** Plain-English fetch failure, or null when the last fetch succeeded. */
  rateError: string | null;
  rateFetchedAt: number;
  rateTtlSeconds: number;
  refreshRates: () => Promise<void>;
  /** Converts XLM to USD */
  xlmToUsd: (xlm: number) => number;
  /** Converts XLM to NGN */
  xlmToNgn: (xlm: number) => number;
  /** Converts fiat amount (in selected currency or override) to XLM */
  fiatToXlm: (fiatAmount: number, currencyOverride?: FiatCurrency) => number;
  /** Formats XLM in primary user fiat currency (e.g. "₦15,400" or "$11.00") */
  formatPrimaryFiat: (xlm: number, currencyOverride?: FiatCurrency) => string;
  /** Formats XLM in the secondary fiat currency */
  formatSecondaryFiat: (xlm: number, currencyOverride?: FiatCurrency) => string;
  /** Formats dual fiat summary (e.g. "₦15,400 ($11.00)" or "$11.00 (₦15,400)") */
  formatDualFiatFromXlm: (xlm: number) => string;
  /** Formats a plain fiat amount in the chosen currency */
  formatFiatValue: (amount: number, currencyOverride?: FiatCurrency) => string;
}

const STORAGE_CURRENCY = "ngpay_preferred_fiat_currency";
const RATE_TTL_MS = 30_000;

const CurrencyContext = createContext<CurrencyState>({
  currency: "USD",
  setCurrency: () => {},
  ngnPerUsd: 1400,
  xlmUsd: 0.11,
  xlmSpreadBps: null,
  eurSpreadBps: null,
  rateSource: "loading",
  rateVerdict: "loading",
  rateQuoteUsable: false,
  rateFreshnessMessage: null,
  rateIsFallback: false,
  rateAgeSeconds: null,
  rateLoaded: false,
  rateError: null,
  rateFetchedAt: 0,
  rateTtlSeconds: 30,
  refreshRates: async () => {},
  xlmToUsd: (x) => x * 0.11,
  xlmToNgn: (x) => x * 0.11 * 1400,
  fiatToXlm: (a, c) => (c === "NGN" ? a / (0.11 * 1400) : a / 0.11),
  formatPrimaryFiat: (x) => formatUsd(x * 0.11),
  formatSecondaryFiat: (x) => formatNgn(x * 0.11 * 1400),
  formatDualFiatFromXlm: (x) => `${formatUsd(x * 0.11)} (${formatNgn(x * 0.11 * 1400)})`,
  formatFiatValue: (a, c) => (c === "NGN" ? formatNgn(a) : formatUsd(a)),
});

export function useCurrency() {
  return useContext(CurrencyContext);
}

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [currency, setCurrencyState] = useState<FiatCurrency>("USD");
  const [ngnPerUsd, setNgnPerUsd] = useState(1400);
  const [xlmUsd, setXlmUsd] = useState(0.11);
  const [xlmSpreadBps, setXlmSpreadBps] = useState<number | null>(null);
  const [eurSpreadBps, setEurSpreadBps] = useState<number | null>(null);
  const [rateSource, setRateSource] = useState("loading");
  const [rateVerdict, setRateVerdict] = useState<
    "fresh" | "degraded" | "stale" | "loading"
  >("loading");
  const [rateQuoteUsable, setRateQuoteUsable] = useState(false);
  const [rateFreshnessMessage, setRateFreshnessMessage] = useState<string | null>(null);
  const [rateIsFallback, setRateIsFallback] = useState(false);
  const [rateAgeSeconds, setRateAgeSeconds] = useState<number | null>(null);
  const [rateLoaded, setRateLoaded] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);
  const [rateFetchedAt, setRateFetchedAt] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(STORAGE_CURRENCY);
    if (saved === "NGN" || saved === "USD") {
      setCurrencyState(saved);
    }
  }, []);

  const setCurrency = useCallback((c: FiatCurrency) => {
    setCurrencyState(c);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_CURRENCY, c);
    }
  }, []);

  const refreshRates = useCallback(async () => {
    try {
      const res = await fetch("/api/oracles");
      if (!res.ok) {
        setRateError("Live rates couldn't be loaded just now.");
        return;
      }
      const o = await res.json();
      if (!o?.fx?.ngnPerUsd || !o?.crypto?.xlmUsd) {
        setRateError("Live rates couldn't be loaded just now.");
        return;
      }
      if (o?.fx?.ngnPerUsd && Number(o.fx.ngnPerUsd) > 0) {
        setNgnPerUsd(Number(o.fx.ngnPerUsd));
      }
      if (o?.crypto?.xlmUsd && Number(o.crypto.xlmUsd) > 0) {
        setXlmUsd(Number(o.crypto.xlmUsd));
      }
      setXlmSpreadBps(
        typeof o?.guardedOnChain?.xlmGuard?.spread_bps === "number"
          ? o.guardedOnChain.xlmGuard.spread_bps
          : null
      );
      setEurSpreadBps(
        typeof o?.guardedOnChain?.eurGuard?.spread_bps === "number"
          ? o.guardedOnChain.eurGuard.spread_bps
          : null
      );
      if (o?.fx?.source) setRateSource(String(o.fx.source));
      // Freshness (bug M6): never present a stale/fallback rate as live.
      const freshness = o?.freshness;
      if (freshness?.verdict) {
        setRateVerdict(freshness.verdict);
        setRateQuoteUsable(freshness.quoteUsable === true);
        setRateFreshnessMessage(
          freshness.verdict === "fresh" ? null : String(freshness.consumerMessage ?? "")
        );
        setRateIsFallback(freshness.ngnIsFallback === true);
        setRateAgeSeconds(
          typeof freshness.fx?.ageSeconds === "number" ? freshness.fx.ageSeconds : null
        );
      }
      setRateLoaded(true);
      setRateError(null);
      setRateFetchedAt(Date.now());
    } catch {
      setRateError("Live rates couldn't be loaded just now.");
    }
  }, []);

  useEffect(() => {
    refreshRates();
    const refreshId = setInterval(refreshRates, RATE_TTL_MS);
    const tickId = setInterval(() => setNowTick(Date.now()), 1000);
    return () => {
      clearInterval(refreshId);
      clearInterval(tickId);
    };
  }, [refreshRates]);

  const rateTtlSeconds = Math.max(
    0,
    Math.ceil((rateFetchedAt + RATE_TTL_MS - nowTick) / 1000)
  );

  const xlmToUsd = useCallback((xlm: number) => xlm * xlmUsd, [xlmUsd]);
  const xlmToNgn = useCallback(
    (xlm: number) => xlm * xlmUsd * ngnPerUsd,
    [xlmUsd, ngnPerUsd]
  );

  const fiatToXlm = useCallback(
    (fiatAmount: number, currencyOverride?: FiatCurrency) => {
      const cur = currencyOverride ?? currency;
      if (!Number.isFinite(fiatAmount) || fiatAmount <= 0 || xlmUsd <= 0) {
        return 0;
      }
      const usd = cur === "NGN" ? fiatAmount / ngnPerUsd : fiatAmount;
      return usd / xlmUsd;
    },
    [currency, ngnPerUsd, xlmUsd]
  );

  const formatFiatValue = useCallback(
    (amount: number, currencyOverride?: FiatCurrency) => {
      const cur = currencyOverride ?? currency;
      return cur === "NGN" ? formatNgn(amount) : formatUsd(amount);
    },
    [currency]
  );

  const formatPrimaryFiat = useCallback(
    (xlm: number, currencyOverride?: FiatCurrency) => {
      const cur = currencyOverride ?? currency;
      return cur === "NGN" ? formatNgn(xlmToNgn(xlm)) : formatUsd(xlmToUsd(xlm));
    },
    [currency, xlmToNgn, xlmToUsd]
  );

  const formatSecondaryFiat = useCallback(
    (xlm: number, currencyOverride?: FiatCurrency) => {
      const cur = currencyOverride ?? currency;
      return cur === "NGN" ? formatUsd(xlmToUsd(xlm)) : formatNgn(xlmToNgn(xlm));
    },
    [currency, xlmToNgn, xlmToUsd]
  );

  const formatDualFiatFromXlm = useCallback(
    (xlm: number) => {
      const primary = formatPrimaryFiat(xlm);
      const secondary = formatSecondaryFiat(xlm);
      return `${primary} (${secondary})`;
    },
    [formatPrimaryFiat, formatSecondaryFiat]
  );

  const value = useMemo<CurrencyState>(
    () => ({
      currency,
      setCurrency,
      ngnPerUsd,
      xlmUsd,
      xlmSpreadBps,
      eurSpreadBps,
      rateSource,
      rateVerdict,
      rateQuoteUsable,
      rateFreshnessMessage,
      rateIsFallback,
      rateAgeSeconds,
      rateLoaded,
      rateError,
      rateFetchedAt,
      rateTtlSeconds,
      refreshRates,
      xlmToUsd,
      xlmToNgn,
      fiatToXlm,
      formatPrimaryFiat,
      formatSecondaryFiat,
      formatDualFiatFromXlm,
      formatFiatValue,
    }),
    [
      currency,
      setCurrency,
      ngnPerUsd,
      xlmUsd,
      xlmSpreadBps,
      eurSpreadBps,
      rateSource,
      rateVerdict,
      rateQuoteUsable,
      rateFreshnessMessage,
      rateIsFallback,
      rateAgeSeconds,
      rateLoaded,
      rateError,
      rateFetchedAt,
      rateTtlSeconds,
      refreshRates,
      xlmToUsd,
      xlmToNgn,
      fiatToXlm,
      formatPrimaryFiat,
      formatSecondaryFiat,
      formatDualFiatFromXlm,
      formatFiatValue,
    ]
  );

  return (
    <CurrencyContext.Provider value={value}>
      {children}
    </CurrencyContext.Provider>
  );
}
