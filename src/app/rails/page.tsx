"use client";

import React, { useEffect, useState } from "react";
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
}

interface OracleData {
  fx: {
    ngnPerUsd: number;
    eurUsd: number | null;
    gbpUsd: number | null;
    source: string;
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

  const ratesLive = Boolean(oracles?.fx?.ngnPerUsd && oracles?.crypto?.xlmUsd);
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
        <div className="mono-label text-[#34D399]">
          Orbit Rails · Protected Exchange Rates &amp; Cash-Out
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Protected exchange rates, cash ramps, and transfer previews.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Live USD/NGN rates checked against two independent feeds — if the
          feeds disagree, quotes pause instead of guessing. Testnet-live tools
          and preview-only mainnet partners are clearly separated below.
        </p>
      </div>

      {/* Which box is real: one summary before any numbers */}
      <div className="rounded-2xl bg-[#0B1210] border border-white/[0.1] px-4 py-3.5 text-xs leading-relaxed text-[#9FB3AA]">
        <strong className="text-[#F3F7F5]">Which box is real?</strong>{" "}
        <span className="text-[#34D399] font-semibold">Live on Stellar Testnet:</span>{" "}
        the rate guard, the test cash-in/out partner, and test-token flows —
        real transactions, free test tokens, no real money.{" "}
        <span className="text-[#F59E0B] font-semibold">Preview / mainnet adapter:</span>{" "}
        Naira bank ramps, cross-chain quotes, and planned Africa corridors —
        real or reference quotes for planning, but they cannot move real
        money from this build yet.
      </div>

      {/* 0. Paj Cash v2 Nigeria NGN On/Off-Ramp */}
      <PajNgnRampPanel />

      {/* 1. Protected Exchange Rate Converter + Cash-In / Cash-Out */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 min-w-0 orbit-card rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="mono-label text-[#34D399]">
                Live on Stellar Testnet
              </div>
              <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
                <ShieldCheck className="w-5 h-5 text-[#10B981]" />
                {spreadKnown ? "Protected Rate Converter" : "Rate Converter"}
              </h2>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#050908]/80 border border-[#10B981]/30 font-mono text-xs text-[#34D399]">
              {spreadKnown
                ? `Feed difference ${formatSpreadPercent(xlmSpreadBps)}`
                : "Feed difference unavailable"}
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

          {!loadingRates && !ratesLive && (
            <p className="text-xs text-[#F59E0B] leading-relaxed">
              Live rates couldn&apos;t be loaded, so the numbers below use
              reference fallback rates — a preview for planning, not a live
              or protected quote.
            </p>
          )}
          {ratesLive && !spreadKnown && (
            <p className="text-xs text-[#F59E0B] leading-relaxed">
              Rates are live, but the on-chain feed-difference check
              isn&apos;t available right now, so treat this converter as a
              preview rather than a protected quote.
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
                <div>
                  ≈{" "}
                  <strong className="text-[#34D399]">
                    {currency === "NGN" ? formatUsd(usdEq) : formatNgn(ngnEq)}
                  </strong>
                </div>
                <div className="text-[#F59E0B]">{xlmEq.toFixed(2)} XLM</div>
              </div>
            </div>
            {spreadKnown && validAmt > 0 && (
              <p className="text-xs text-[#9FB3AA] leading-relaxed">
                Cost of the feed difference on this amount: about{" "}
                <span className="font-mono text-[#F3F7F5]">
                  {formatNgn((ngnEq * (xlmSpreadBps as number)) / 10000)} (
                  {formatSpreadPercent(xlmSpreadBps)})
                </span>{" "}
                — that&apos;s the gap between the two price feeds the guard
                checks, not an ngPAY fee.
              </p>
            )}

            <details className="pt-2 border-t border-white/[0.06] group">
              <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
                <span className="mono-label">
                  Advanced / Verify rate guard on ledger
                </span>
                <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2 space-y-1.5 text-xs text-[#9FB3AA]">
                <p>
                  FX Guard compares Stellar Reflector feeds against a secondary
                  attestation. Current feed differences: XLM{" "}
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
                Live on Stellar Testnet · Payment Partner Demo
              </div>
              <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
                <Building2 className="w-5 h-5 text-[#F59E0B]" />
                Cash-In &amp; Cash-Out Partners
              </h2>
            </div>
            <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-[#10B981]/15 text-[#34D399]">
              {sep24?.anchor?.live ? "TEST PARTNER ONLINE" : "CHECKING"}
            </span>
          </div>

          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            Payment partners (called <strong className="text-[#F3F7F5]">anchors</strong>{" "}
            on Stellar, using the <span className="font-mono">SEP-24</span>{" "}
            standard) connect local bank accounts to digital dollars. Try
            Stellar&apos;s official Testnet demo partner below — no real money
            moves.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={sep24Kind}
              onChange={(e) =>
                setSep24Kind(e.target.value as "deposit" | "withdraw")
              }
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs text-[#F3F7F5]"
            >
              <option value="withdraw">Cash Out to bank (Withdraw)</option>
              <option value="deposit">Cash In (Deposit)</option>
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
                    ? "SRT — test dollars (demo partner)"
                    : code === "USDC"
                    ? "USDC — digital dollars"
                    : code === "native"
                    ? "XLM — Stellar test tokens"
                    : code}
                </option>
              ))}
            </select>
            <button
              disabled={sep24Busy}
              onClick={launchSep24}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-bold text-xs cursor-pointer"
            >
              {sep24Busy ? "Opening..." : "Try Testnet Ramp"}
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
                Testnet {sep24Session.kind} session ready (
                {sep24Session.assetCode})
              </div>
              <button
                type="button"
                onClick={() => openExternalUrl(sep24Session.interactiveUrl)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold text-xs cursor-pointer"
              >
                Open Test Partner Flow
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="space-y-2 pt-3 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="mono-label text-[#F59E0B]">
                Planned Africa Cash Corridors (Mainnet Adapter)
              </span>
              <span className="font-mono text-[11px] text-[#9FB3AA]">
                NOT LIVE YET
              </span>
            </div>
            <p className="text-xs text-[#9FB3AA]">
              These licensed partners are planned mainnet integrations — they
              are shown for architecture transparency and cannot move real money
              on this Testnet build.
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
              Quote Preview Only · Mainnet Adapter (Not Live for Real Swaps Yet)
            </div>
            <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
              <ArrowLeftRight className="w-5 h-5 text-[#F59E0B]" />
              Bring Funds From Other Blockchains Into Stellar
            </h2>
          </div>
          {publicKey ? (
            <span className="font-mono text-xs text-[#9FB3AA]">
              QUOTED FOR {shortenStellar(publicKey, 4)}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-[#F59E0B]">
              NOT QUOTED FOR YOU YET
            </span>
          )}
        </div>

        <p className="text-xs text-[#9FB3AA] flex items-start gap-2">
          <Info className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <span>
            Preview live cross-chain routing quotes into Stellar. Actual swap
            execution is in adapter stage and disabled until mainnet launch.
            {!publicKey &&
              " Connect your Stellar wallet to quote for your own address — until then this preview uses a sample recipient, so treat the numbers as illustrative."}
          </span>
        </p>

        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs text-[#9FB3AA] mb-1">
              From Network / Coin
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
              Receive on Stellar
            </label>
            <select
              value={selectedDest}
              onChange={(e) => setSelectedDest(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs text-[#F3F7F5]"
            >
              {(bridge?.nearIntents?.stellarDestinations || []).map((d) => (
                <option key={d.assetId} value={d.assetId}>
                  Stellar · {d.symbol}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#9FB3AA] mb-1">
              Amount to Receive (USD)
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
            {quoting ? "Checking Quote..." : "Preview Quote"}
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
              (≈ {formatNgn(bridgeUsd * ngnPerUsd)}) on Stellar
            </div>
            {quoteRes.timeEstimate && (
              <span className="text-[#9FB3AA]">
                Est. ~{quoteRes.timeEstimate}s (quote preview · mainnet adapter)
              </span>
            )}
          </div>
        )}

        {/* Advanced protocol tool tucked cleanly out of primary view */}
        <details className="pt-3 border-t border-white/[0.08] group">
          <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
            <span className="mono-label">
              Advanced / Circle CCTP v2 Testnet Transfer Status Lookup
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
