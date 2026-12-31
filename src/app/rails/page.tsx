"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
  ExternalLink,
  ArrowLeftRight,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Search,
  ChevronDown,
  Info,
} from "lucide-react";
import {
  formatNgn,
  formatSpreadPercent,
  formatUsd,
  shortenStellar,
} from "@/lib/format";
import { humanizeError, type HumanError } from "@/lib/human-errors";
import { stellarExpertContractUrl } from "@/lib/stellar-config";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";
import { useCurrency } from "@/components/CurrencyProvider";
import { PajNgnRampPanel } from "@/components/PajNgnRampPanel";

interface GuardFeed {
  spread_bps?: number;
  ageSeconds?: number | null;
  stale?: boolean;
}

interface OracleData {
  fx: {
    ngnPerUsd: number;
    eurUsd: number | null;
    gbpUsd: number | null;
    source: string;
    ageSeconds?: number | null;
    stale?: boolean;
    isFallback?: boolean;
    sourceLabel?: string;
  };
  freshness?: {
    verdict: "fresh" | "degraded" | "stale";
    quoteUsable: boolean;
    consumerMessage: string;
    ngnIsFallback: boolean;
  };
  crypto: {
    xlmUsd: number | null;
    btcUsd: number | null;
    ethUsd: number | null;
  };
  guardedOnChain: {
    contractId: string | null;
    xlmGuard: GuardFeed | null;
    eurGuard: GuardFeed | null;
  };
}

interface BridgeData {
  cctp: {
    stellarDomain: number;
    tokenMessengerMinter: string;
    messageTransmitter: string;
    cctpForwarder: string;
    sourceDomains: Array<{ name: string; domain: number; token: string }>;
  };
  nearIntents: {
    liveDepositEnabled?: boolean;
    stellarDestinations: Array<{
      assetId: string;
      symbol: string;
      decimals: number;
    }>;
    origins: Array<{
      assetId: string;
      symbol: string;
      blockchain: string;
      chainLabel: string;
    }>;
  };
}

interface Sep24Data {
  anchor: {
    domain: string;
    depositAssets: Record<string, { enabled?: boolean }>;
    live: boolean;
  };
  africaMainnetAnchors: Array<{
    name: string;
    corridor: string;
    standard: string;
    url: string;
  }>;
}

export default function RailsPage() {
  const { publicKey, canSign, signTransactionXdr } = useStellarWallet();
  const { openExternalUrl, haptic } = useTelegram();
  const { currency, setCurrency } = useCurrency();

  const [oracles, setOracles] = useState<OracleData | null>(null);
  const [bridge, setBridge] = useState<BridgeData | null>(null);
  const [sep24, setSep24] = useState<Sep24Data | null>(null);
  const [loadingRates, setLoadingRates] = useState(true);

  // Start empty so a USD user never sees a ₦50,000-sized number flash
  // (or vice versa); the effect below fills a currency-consistent default.
  const [converterAmount, setConverterAmount] = useState<string>("");
  const [converterInit, setConverterInit] = useState(false);

  // Live Testnet SEP-24 interactive launcher
  const [sep24Kind, setSep24Kind] = useState<"deposit" | "withdraw">("withdraw");
  const [sep24Asset, setSep24Asset] = useState("SRT");
  const [sep24Busy, setSep24Busy] = useState(false);
  const [sep24Session, setSep24Session] = useState<{
    interactiveUrl: string;
    transactionId: string;
    kind: string;
    assetCode: string;
  } | null>(null);
  const [sep24Err, setSep24Err] = useState<HumanError | null>(null);

  // Circle CCTP v2 receipt lookup
  const [cctpDomain, setCctpDomain] = useState(0);
  const [cctpTxHash, setCctpTxHash] = useState("");
  const [cctpBusy, setCctpBusy] = useState(false);
  const [cctpRes, setCctpRes] = useState<string | null>(null);

  // Cross-chain quote preview
  const [selectedOrigin, setSelectedOrigin] = useState("");
  const [selectedDest, setSelectedDest] = useState("");
  const [bridgeUsd, setBridgeUsd] = useState(25);
  const [quoteRes, setQuoteRes] = useState<{
    amountInFormatted?: string;
    amountOutFormatted?: string;
    timeEstimate?: number;
  } | null>(null);
  const [quoteErr, setQuoteErr] = useState<HumanError | null>(null);
  const [quoting, setQuoting] = useState(false);

  useEffect(() => {
    if (!converterInit) {
      setConverterAmount(currency === "NGN" ? "50000" : "50");
      setConverterInit(true);
    }
  }, [currency, converterInit]);

  useEffect(() => {
    fetch("/api/oracles")
      .then((r) => r.json())
      .then(setOracles)
      .catch(() => {})
      .finally(() => setLoadingRates(false));
    fetch("/api/bridge")
      .then((r) => r.json())
      .then((d: BridgeData) => {
        setBridge(d);
        if (d?.nearIntents?.origins?.length) {
          setSelectedOrigin(d.nearIntents.origins[0].assetId);
        }
        if (d?.nearIntents?.stellarDestinations?.length) {
          const usdc = d.nearIntents.stellarDestinations.find(
            (x) => x.symbol.toUpperCase() === "USDC"
          );
          setSelectedDest(
            usdc?.assetId || d.nearIntents.stellarDestinations[0].assetId
          );
        }
      })
      .catch(() => {});
    fetch("/api/sep24").then((r) => r.json()).then(setSep24).catch(() => {});
  }, []);

  const launchSep24 = async () => {
    setSep24Busy(true);
    setSep24Err(null);
    setSep24Session(null);
    try {
      if (canSign && publicKey) {
        const chRes = await fetch("/api/sep24", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "sep10_challenge", account: publicKey }),
        });
        const ch = await chRes.json();
        if (!chRes.ok) throw new Error(ch.error || "Sign-in challenge failed");

        const signedChallengeXdr = await signTransactionXdr(
          ch.transactionXdr,
          ch.networkPassphrase
        );

        const startRes = await fetch("/api/sep24", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "start_interactive",
            signedChallengeXdr,
            kind: sep24Kind,
            assetCode: sep24Asset,
            account: publicKey,
          }),
        });
        const session = await startRes.json();
        if (!startRes.ok) throw new Error(session.error || "Could not start ramp");
        setSep24Session(session);
        haptic("success");
      } else {
        const res = await fetch("/api/sep24", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "demo_interactive",
            kind: sep24Kind,
            assetCode: sep24Asset,
          }),
        });
        const session = await res.json();
        if (!res.ok) throw new Error(session.error || "Could not start ramp");
        setSep24Session(session);
        haptic("success");
      }
    } catch (err) {
      setSep24Err(humanizeError(err, { surface: "rails" }));
      haptic("error");
    } finally {
      setSep24Busy(false);
    }
  };

  const checkCctp = async () => {
    if (!cctpTxHash.trim()) return;
    setCctpBusy(true);
    setCctpRes(null);
    try {
      const res = await fetch("/api/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cctp_attestation",
          sourceDomain: cctpDomain,
          transactionHash: cctpTxHash.trim(),
        }),
      });
      const json = await res.json();
      setCctpRes(JSON.stringify(json.data || json, null, 2).slice(0, 420));
    } finally {
      setCctpBusy(false);
    }
  };

  const runBridgeQuote = async () => {
    if (!selectedOrigin || !selectedDest || !bridge) return;
    setQuoting(true);
    setQuoteErr(null);
    setQuoteRes(null);
    try {
      const destObj = bridge.nearIntents.stellarDestinations.find(
        (d) => d.assetId === selectedDest
      );
      const res = await fetch("/api/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "near_quote",
          originAsset: selectedOrigin,
          destinationAsset: selectedDest,
          destinationDecimals: destObj?.decimals ?? 7,
          exactOutAmount: Number(bridgeUsd),
          recipientStellarAddress:
            publicKey ||
            "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ",
          refundAddress: "0x000000000000000000000000000000000000dEaD",
          dry: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) setQuoteErr(humanizeError(data?.error, { surface: "rails" }));
      else {
        setQuoteRes(data.quote || data);
        haptic("success");
      }
    } catch (err) {
      setQuoteErr(humanizeError(err, { surface: "rails" }));
    } finally {
      setQuoting(false);
    }
  };

  const ratesPresent = Boolean(oracles?.fx?.ngnPerUsd && oracles?.crypto?.xlmUsd);
  // Stale rates are not "live" and must not drive a confident quote (M6).
  const ratesLive = ratesPresent && oracles?.freshness?.quoteUsable !== false;
  const ratesDegraded = oracles?.freshness?.verdict === "degraded";
  const ngnAgeLabel =
    typeof oracles?.fx?.ageSeconds === "number"
      ? oracles.fx.ageSeconds < 3600
        ? `${Math.max(1, Math.round(oracles.fx.ageSeconds / 60))} min old`
        : `${(oracles.fx.ageSeconds / 3600).toFixed(1)}h old`
      : null;
  const ngnPerUsd = oracles?.fx?.ngnPerUsd ?? 1400;
  const xlmUsd = oracles?.crypto?.xlmUsd ?? 0.11;
  const xlmSpreadBps = oracles?.guardedOnChain?.xlmGuard?.spread_bps;
  const eurSpreadBps = oracles?.guardedOnChain?.eurGuard?.spread_bps;
  const spreadKnown =
    typeof xlmSpreadBps === "number" && !Number.isNaN(xlmSpreadBps);
  const rawAmt = Number(converterAmount);
  const validAmt = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 0;
  const usdEq = currency === "NGN" ? validAmt / ngnPerUsd : validAmt;
  const ngnEq = currency === "NGN" ? validAmt : validAmt * ngnPerUsd;
  const xlmEq = xlmUsd > 0 ? usdEq / xlmUsd : 0;

  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <div className="mono-label text-[#34D399]">Your money, moving</div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Send, receive &amp; cash out.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Got paid in dollars? See what it&apos;s worth in naira, try cashing
          in and out with free demo money, and preview what you&apos;d receive
          from other networks. No crypto knowledge needed — and we&apos;ll
          always tell you plainly what&apos;s a demo today and what&apos;s
          still coming.
        </p>
      </div>

      {/* Which box is real: one summary before any numbers */}
      <div className="rounded-2xl bg-[#0B1210] border border-white/[0.1] px-4 py-3.5 text-xs leading-relaxed text-[#9FB3AA]">
        <strong className="text-[#F3F7F5]">First, the honest bit:</strong>{" "}
        <span className="text-[#34D399] font-semibold">You can try today (demo):</span>{" "}
        live exchange rates, a practice cash-in / cash-out, and test payments
        — all with free demo money, so nothing real is at risk.{" "}
        <span className="text-[#F59E0B] font-semibold">Still coming:</span>{" "}
        cashing out real money to your Nigerian bank account. The previews
        below show how it will feel, but they can&apos;t move real money yet.
        When that changes, we&apos;ll say so here first — with the rate and
        fee shown before you confirm, never after.{" "}
        <Link href="/fees" className="text-[#34D399] font-semibold hover:underline">
          See what things cost
        </Link>
      </div>

      {/* 0. Paj Cash v2 Nigeria NGN On/Off-Ramp */}
      <PajNgnRampPanel />

      {/* 1. Protected Exchange Rate Converter + Cash-In / Cash-Out */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 min-w-0 orbit-card rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="mono-label text-[#34D399]">
                Live rate · checked against two sources
              </div>
              <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
                <ShieldCheck className="w-5 h-5 text-[#10B981]" />
                What is my money worth today?
              </h2>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#050908]/80 border border-[#10B981]/30 font-mono text-xs text-[#34D399]">
              {oracles?.guardedOnChain?.xlmGuard?.stale
                ? "Rate safety check is out of date — treat rates as a guide"
                : spreadKnown
                  ? `Rate double-checked · feeds agree within ${formatSpreadPercent(xlmSpreadBps)}`
                  : "Rate check unavailable right now"}
            </span>
          </div>

          {loadingRates ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-16 rounded-xl bg-white/[0.05] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono">
              {[
                { k: "USD / NGN", v: formatNgn(ngnPerUsd) },
                { k: "EUR / USD", v: formatUsd(oracles?.fx?.eurUsd, 4) },
                { k: "GBP / USD", v: formatUsd(oracles?.fx?.gbpUsd, 4) },
                { k: "XLM / USD", v: formatUsd(oracles?.crypto?.xlmUsd, 4) },
                { k: "BTC / USD", v: formatUsd(oracles?.crypto?.btcUsd, 0) },
                { k: "ETH / USD", v: formatUsd(oracles?.crypto?.ethUsd, 0) },
              ].map((item) => (
                <div
                  key={item.k}
                  className="rounded-xl bg-[#050908]/80 border border-white/[0.06] p-3"
                >
                  <div className="text-[11px] text-[#9FB3AA]">{item.k}</div>
                  <div className="font-bold text-[#F3F7F5] mt-0.5">{item.v}</div>
                </div>
              ))}
            </div>
          )}

          {!loadingRates && !ratesPresent && (
            <p className="text-xs text-[#F59E0B] leading-relaxed">
              We couldn&apos;t load today&apos;s live rate, so the numbers
              below use a reference rate for planning only. Don&apos;t rely on
              them for a real payment.
            </p>
          )}
          {!loadingRates && ratesPresent && !ratesLive && (
            <p className="text-xs text-[#F59E0B] leading-relaxed">
              {oracles?.freshness?.consumerMessage ??
                "Rates are too old to quote from right now."}
            </p>
          )}
          {!loadingRates && ratesLive && ratesDegraded && (
            <p className="text-xs text-[#F59E0B] leading-relaxed">
              {oracles?.fx?.isFallback
                ? `Naira rate is from a backup source (${oracles.fx.sourceLabel ?? "fallback"}${ngnAgeLabel ? `, ${ngnAgeLabel}` : ""}), not the live on-chain feed — use it as a guide, not a final quote.`
                : (oracles?.freshness?.consumerMessage ??
                  "Rates are a guide right now.")}
            </p>
          )}
          {ratesLive && !spreadKnown && (
            <p className="text-xs text-[#F59E0B] leading-relaxed">
              The rate is live, but our second safety check on it isn&apos;t
              available right now — treat this as a guide, not a final quote.
            </p>
          )}

          <div className="rounded-xl bg-[#050908]/85 border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#9FB3AA]">
                Convert {currency === "NGN" ? "Naira (NGN)" : "US Dollars (USD)"}
              </label>
              <div className="inline-flex rounded-lg bg-[#0B1210] border border-white/[0.1] p-0.5 font-mono text-[11px]">
                {(["NGN", "USD"] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => {
                      setCurrency(cur);
                      setConverterAmount(cur === "NGN" ? "50000" : "50");
                    }}
                    className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                      currency === cur
                        ? "bg-[#10B981] text-[#050908]"
                        : "text-[#9FB3AA]"
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-44">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono font-bold text-[#9FB3AA]">
                  {currency === "NGN" ? "₦" : "$"}
                </span>
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={converterAmount}
                  onChange={(e) => setConverterAmount(e.target.value)}
                  className="w-full min-h-[42px] pl-7 pr-3 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] font-mono text-sm font-bold text-[#F3F7F5] outline-none focus:border-[#10B981]"
                />
              </div>
              <div className="text-xs font-mono text-[#F3F7F5] space-y-0.5">
                {ratesLive ? (
                  <>
                    <div>
                      ≈{" "}
                      <strong className="text-[#34D399]">
                        {currency === "NGN" ? formatUsd(usdEq) : formatNgn(ngnEq)}
                      </strong>
                      {ratesDegraded && (
                        <span className="text-[#F59E0B]"> (guide rate)</span>
                      )}
                    </div>
                    <div className="text-[#F59E0B]">{xlmEq.toFixed(2)} XLM</div>
                  </>
                ) : (
                  <div className="text-[#F59E0B]">
                    Conversion paused — rates are too old to quote from.
                  </div>
                )}
              </div>
            </div>
            {spreadKnown && validAmt > 0 && (
              <p className="text-xs text-[#9FB3AA] leading-relaxed">
                Our two rate sources differ slightly. On this amount that gap
                is about{" "}
                <span className="font-mono text-[#F3F7F5]">
                  {formatNgn((ngnEq * (xlmSpreadBps as number)) / 10000)} (
                  {formatSpreadPercent(xlmSpreadBps)})
                </span>{" "}
                — that&apos;s just the gap between the two sources, not a fee
                we charge. If they ever disagree by a lot, we pause quotes
                instead of guessing with your money.
              </p>
            )}

            <details className="pt-2 border-t border-white/[0.06] group">
              <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
                <span className="mono-label">
                  For developers: how the rate safety check works
                </span>
                <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2 space-y-1.5 text-xs text-[#9FB3AA]">
                <p>
                  The FX Guard contract compares Stellar Reflector (SEP-40)
                  feeds against a secondary attestation. Current spreads: XLM{" "}
                  <span className="font-mono text-[#F3F7F5]">
                    {spreadKnown
                      ? formatSpreadPercent(xlmSpreadBps)
                      : "unavailable"}
                  </span>{" "}
                  · EUR{" "}
                  <span className="font-mono text-[#F3F7F5]">
                    {typeof eurSpreadBps === "number"
                      ? formatSpreadPercent(eurSpreadBps)
                      : "unavailable"}
                  </span>
                  . If the feeds disagree beyond the guard&apos;s limit,
                  quotes pause instead of guessing.
                </p>
                {oracles?.guardedOnChain?.contractId && (
                  <a
                    href={stellarExpertContractUrl(
                      oracles.guardedOnChain.contractId
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#38BDF8] hover:underline font-mono inline-flex items-center gap-1"
                  >
                    Inspect FX Guard contract on Stellar Testnet
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </details>
          </div>
        </div>

        {/* Cash-In / Cash-Out Partners */}
        <div className="lg:col-span-6 min-w-0 glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="mono-label text-[#34D399]">
                Try it now · practice cash-in &amp; cash-out
              </div>
              <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
                <Building2 className="w-5 h-5 text-[#F59E0B]" />
                Put money in, take money out (demo)
              </h2>
            </div>
            <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-[#10B981]/15 text-[#34D399]">
              {sep24?.anchor?.live ? "DEMO OPEN" : "CHECKING"}
            </span>
          </div>

          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            This is how cashing out will feel: pick cash out or cash in,
            choose an amount, and follow the guided steps. It runs on demo
            money today, so practise freely — nothing real moves.{" "}
            <Link href="/developers" className="text-[#34D399] font-semibold hover:underline">
              Developers: the partner standard behind this
            </Link>
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={sep24Kind}
              onChange={(e) =>
                setSep24Kind(e.target.value as "deposit" | "withdraw")
              }
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs text-[#F3F7F5]"
            >
              <option value="withdraw">Cash out to my bank</option>
              <option value="deposit">Cash in (add money)</option>
            </select>
            <select
              value={sep24Asset}
              onChange={(e) => setSep24Asset(e.target.value)}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs font-mono text-[#F3F7F5]"
            >
              {(Object.keys(sep24?.anchor?.depositAssets || {}).length > 0
                ? Object.keys(sep24?.anchor?.depositAssets || {})
                : ["SRT", "USDC", "native"]
              ).map((code) => (
                <option key={code} value={code}>
                  {code === "SRT"
                    ? "Demo dollars (practice money)"
                    : code === "USDC"
                    ? "Digital dollars (USDC)"
                    : code === "native"
                    ? "Stellar demo tokens (XLM)"
                    : code}
                </option>
              ))}
            </select>
            <button
              disabled={sep24Busy}
              onClick={launchSep24}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-bold text-xs cursor-pointer"
            >
              {sep24Busy ? "Opening..." : "Start the demo"}
            </button>
          </div>

          {sep24Err && (
            <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-3 text-xs text-[#F87171] space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {sep24Err.message}
              </div>
              <p className="text-[#F3F7F5]/85 pl-5">{sep24Err.nextStep}</p>
            </div>
          )}

          {sep24Session && (
            <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/35 p-3.5 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[#34D399]">
                <CheckCircle2 className="w-4 h-4" />
                Your demo {sep24Session.kind === "withdraw" ? "cash-out" : "cash-in"} is ready (
                {sep24Session.assetCode})
              </div>
              <button
                type="button"
                onClick={() => openExternalUrl(sep24Session.interactiveUrl)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold text-xs cursor-pointer"
              >
                Continue the demo
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="space-y-2 pt-3 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="mono-label text-[#F59E0B]">
                Cashing out for real, across Africa — coming
              </span>
              <span className="font-mono text-[11px] text-[#9FB3AA]">
                COMING SOON
              </span>
            </div>
            <p className="text-xs text-[#9FB3AA]">
              These are the kinds of licensed partners we plan to connect so
              you can cash out to a local bank account. They aren&apos;t
              connected yet and can&apos;t move real money today — we list
              them so you can see where this is headed, not as a promise.
            </p>
            {(sep24?.africaMainnetAnchors || []).map((a) => (
              <div
                key={a.name}
                className="flex items-center justify-between gap-2 bg-[#050908] border border-white/[0.06] rounded-xl px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="font-bold text-[#F3F7F5]">{a.name}</div>
                  <div className="text-xs text-[#9FB3AA]">{a.corridor}</div>
                </div>
                <a
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#38BDF8] hover:underline shrink-0 p-1"
                  title={`Visit ${a.name}`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Cross-Chain Incoming Quotes (Clearly Labelled Preview Only / Mainnet Adapter) */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="mono-label text-[#F59E0B]">
              Preview only · not live for real money yet
            </div>
            <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
              <ArrowLeftRight className="w-5 h-5 text-[#F59E0B]" />
              Money sitting in another app or network?
            </h2>
          </div>
          {publicKey ? (
            <span className="font-mono text-xs text-[#9FB3AA]">
              PREVIEW FOR {shortenStellar(publicKey, 4)}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-[#F59E0B]">
              SAMPLE PREVIEW
            </span>
          )}
        </div>

        <p className="text-xs text-[#9FB3AA] flex items-start gap-2">
          <Info className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <span>
            See what you&apos;d receive if you brought money over from
            another network into ngPAY Orbit. This is a preview of the rate
            only — the actual move isn&apos;t live yet.
            {!publicKey &&
              " Connect your wallet to preview for your own account; until then we use a sample account, so treat the numbers as an example."}
          </span>
        </p>

        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs text-[#9FB3AA] mb-1">
              Money is currently in
            </label>
            <select
              value={selectedOrigin}
              onChange={(e) => setSelectedOrigin(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs text-[#F3F7F5]"
            >
              {(bridge?.nearIntents?.origins || []).map((o) => (
                <option key={o.assetId} value={o.assetId}>
                  {o.chainLabel} · {o.symbol}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#9FB3AA] mb-1">
              I want to receive
            </label>
            <select
              value={selectedDest}
              onChange={(e) => setSelectedDest(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs text-[#F3F7F5]"
            >
              {(bridge?.nearIntents?.stellarDestinations || []).map((d) => (
                <option key={d.assetId} value={d.assetId}>
                  ngPAY Orbit · {d.symbol}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#9FB3AA] mb-1">
              Amount I want to receive (USD)
            </label>
            <input
              type="number"
              min={1}
              value={bridgeUsd}
              onChange={(e) => setBridgeUsd(Number(e.target.value))}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs font-mono text-[#F3F7F5]"
            />
          </div>
          <button
            disabled={quoting || !selectedOrigin || !selectedDest}
            onClick={runBridgeQuote}
            className="min-h-[42px] py-2.5 px-4 rounded-xl bg-[#F59E0B] hover:bg-[#F59E0B]/90 disabled:opacity-45 text-[#050908] font-bold text-xs cursor-pointer"
          >
            {quoting ? "Checking..." : "See what I'd receive"}
          </button>
        </div>

        {quoteErr && (
          <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-3 text-xs text-[#F87171] space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {quoteErr.message}
            </div>
            <p className="text-[#F3F7F5]/85 pl-5">{quoteErr.nextStep}</p>
          </div>
        )}

        {quoteRes && (
          <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/30 p-3.5 text-xs font-mono flex flex-wrap items-center justify-between gap-2">
            <div>
              Send{" "}
              <strong className="text-[#F59E0B]">
                {quoteRes.amountInFormatted}
              </strong>{" "}
              → Receive{" "}
              <strong className="text-[#34D399]">
                {quoteRes.amountOutFormatted}
              </strong>{" "}
              (≈ {formatNgn(bridgeUsd * ngnPerUsd)}) in ngPAY Orbit
            </div>
            {quoteRes.timeEstimate && (
              <span className="text-[#9FB3AA]">
                Would take ~{quoteRes.timeEstimate}s · preview only
              </span>
            )}
          </div>
        )}

        {/* Advanced protocol tool tucked cleanly out of primary view */}
        <details className="pt-3 border-t border-white/[0.08] group">
          <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
            <span className="mono-label">
              For developers: transfer status lookup (Circle CCTP v2)
            </span>
            <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-4 space-y-3">
            <p className="text-xs text-[#9FB3AA]">
              Check a Circle CCTP v2 Testnet burn transaction status via
              Circle&apos;s Iris Sandbox API (Stellar Domain 27). Mainnet CCTP
              execution is adapter-stage.
            </p>
            <div className="flex flex-wrap gap-2">
              <select
                value={cctpDomain}
                onChange={(e) => setCctpDomain(Number(e.target.value))}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs text-[#F3F7F5]"
              >
                {(bridge?.cctp?.sourceDomains || []).map((d) => (
                  <option key={d.domain} value={d.domain}>
                    {d.name} (Domain {d.domain})
                  </option>
                ))}
              </select>
              <input
                value={cctpTxHash}
                onChange={(e) => setCctpTxHash(e.target.value)}
                placeholder="Paste 0x burn transaction hash..."
                className="flex-1 min-w-[200px] min-h-[40px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs font-mono text-[#F3F7F5]"
              />
              <button
                disabled={cctpBusy}
                onClick={checkCctp}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] hover:bg-white/[0.06] text-[#F3F7F5] font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                {cctpBusy ? "Checking..." : "Check"}
              </button>
            </div>
            {cctpRes && (
              <pre className="bg-[#050908] border border-white/[0.08] rounded-xl p-3 text-xs font-mono text-[#9FB3AA] overflow-x-auto">
                {cctpRes}
              </pre>
            )}
          </div>
        </details>
      </section>
    </div>
  );
}
