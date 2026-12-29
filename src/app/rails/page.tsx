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
} from "lucide-react";
import { formatNgn, formatUsd, shortenStellar, bpsPlain } from "@/lib/format";
import { humanizeError } from "@/lib/human-error";
import { stellarExpertContractUrl } from "@/lib/stellar-config";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";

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

  const [oracles, setOracles] = useState<OracleData | null>(null);
  const [bridge, setBridge] = useState<BridgeData | null>(null);
  const [sep24, setSep24] = useState<Sep24Data | null>(null);
  const [ngnInput, setNgnInput] = useState(50000);

  // Live Testnet SEP-24 interactive launcher
  const [sep24Kind, setSep24Kind] = useState<"deposit" | "withdraw">("deposit");
  const [sep24Asset, setSep24Asset] = useState("SRT");
  const [sep24Busy, setSep24Busy] = useState(false);
  const [sep24Session, setSep24Session] = useState<{
    interactiveUrl: string;
    transactionId: string;
    kind: string;
    assetCode: string;
  } | null>(null);
  const [sep24Err, setSep24Err] = useState<string | null>(null);

  // Circle CCTP v2 receipt lookup
  const [cctpDomain, setCctpDomain] = useState(0);
  const [cctpTxHash, setCctpTxHash] = useState("");
  const [cctpBusy, setCctpBusy] = useState(false);
  const [cctpRes, setCctpRes] = useState<string | null>(null);

  // NEAR Intents quote
  const [selectedOrigin, setSelectedOrigin] = useState("");
  const [selectedDest, setSelectedDest] = useState("");
  const [bridgeUsd, setBridgeUsd] = useState(25);
  const [quoteRes, setQuoteRes] = useState<{
    amountInFormatted?: string;
    amountOutFormatted?: string;
    timeEstimate?: number;
  } | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);

  useEffect(() => {
    fetch("/api/oracles").then((r) => r.json()).then(setOracles).catch(() => {});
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
        if (!chRes.ok) throw new Error(humanizeError(ch.error));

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
        if (!startRes.ok) throw new Error(humanizeError(session.error));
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
        if (!res.ok) throw new Error(humanizeError(session.error));
        setSep24Session(session);
        haptic("success");
      }
    } catch (err) {
      setSep24Err(humanizeError(err));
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
      if (!res.ok) setQuoteErr(humanizeError(data?.error));
      else {
        setQuoteRes(data.quote || data);
        haptic("success");
      }
    } finally {
      setQuoting(false);
    }
  };

  const ngnPerUsd = oracles?.fx?.ngnPerUsd ?? 1400;
  const xlmUsd = oracles?.crypto?.xlmUsd ?? 0.11;
  const usdEq = ngnInput / ngnPerUsd;
  const xlmEq = xlmUsd > 0 ? usdEq / xlmUsd : 0;

  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <div className="mono-label text-[#34D399]">
          Orbit Rails · FX Guard · Cash-Out &amp; Cross-Chain
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Guarded rates, cash ramps, and incoming routes.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Live USD/NGN with a dual-oracle circuit breaker. If the feeds
          disagree, it stops — it doesn&apos;t guess. Testnet-live tools and
          mainnet production adapters are clearly separated below.
        </p>
      </div>

      {/* 1. FX Guard + SEP-24 Cash Ramp */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 orbit-card rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="mono-label text-[#34D399]">
                Live on Stellar Testnet
              </div>
              <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
                <ShieldCheck className="w-5 h-5 text-[#10B981]" />
                FX Guard Converter
              </h2>
            </div>
            {oracles?.guardedOnChain?.xlmGuard && (
              <span className="px-2.5 py-1 rounded-lg bg-[#050908]/80 border border-[#10B981]/30 font-mono text-[11px] text-[#34D399]">
                {bpsPlain(oracles.guardedOnChain.xlmGuard.spread_bps).toUpperCase()}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs font-mono">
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
                <div className="text-[10px] text-[#9FB3AA]">{item.k}</div>
                <div className="font-bold text-[#F3F7F5] mt-0.5">{item.v}</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-[#050908]/85 border border-white/[0.08] p-4 space-y-3">
            <label className="block text-xs text-[#9FB3AA]">
              Convert Naira (NGN) to Stellar USD / XLM
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="number"
                min={1000}
                step={5000}
                value={ngnInput}
                onChange={(e) => setNgnInput(Number(e.target.value))}
                className="w-40 px-3 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] font-mono text-sm font-bold text-[#F3F7F5] outline-none"
              />
              <div className="text-xs font-mono text-[#F3F7F5]">
                ≈ <strong className="text-[#34D399]">{formatUsd(usdEq)}</strong>{" "}
                ·{" "}
                <strong className="text-[#F59E0B]">{xlmEq.toFixed(1)} XLM</strong>
              </div>
            </div>
            {oracles?.guardedOnChain?.contractId && (
              <div className="text-[11px] font-mono text-[#9FB3AA] flex items-center justify-between">
                <span>
                  Dual-source checks active (XLM{" "}
                  {bpsPlain(oracles.guardedOnChain.xlmGuard?.spread_bps)} · EUR{" "}
                  {bpsPlain(oracles.guardedOnChain.eurGuard?.spread_bps)})
                </span>
                <a
                  href={stellarExpertContractUrl(oracles.guardedOnChain.contractId)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                >
                  Ledger <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        </div>

        {/* Cash-In / Cash-Out (SEP-24) */}
        <div className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="mono-label text-[#34D399]">
                Cash in / out test · live on Stellar Testnet (SEP-24)
              </div>
              <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
                <Building2 className="w-5 h-5 text-[#F59E0B]" />
                Cash-In &amp; Cash-Out Ramps
              </h2>
            </div>
            <span className="font-mono text-[10px] px-2.5 py-1 rounded-lg bg-[#10B981]/15 text-[#34D399]">
              {sep24?.anchor?.live ? "TEST ANCHOR ONLINE" : "CHECKING"}
            </span>
          </div>

          <p className="text-xs text-[#9FB3AA]">
            Test a live interactive deposit or withdrawal session on Stellar&apos;s
            reference anchor (<span className="font-mono text-[#F3F7F5]">testanchor.stellar.org</span>).
          </p>

          <div className="grid grid-cols-3 gap-2">
            <select
              value={sep24Kind}
              onChange={(e) =>
                setSep24Kind(e.target.value as "deposit" | "withdraw")
              }
              className="px-3 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-xs text-[#F3F7F5]"
            >
              <option value="deposit">Deposit (Cash In)</option>
              <option value="withdraw">Withdraw (Cash Out)</option>
            </select>
            <select
              value={sep24Asset}
              onChange={(e) => setSep24Asset(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-xs font-mono text-[#F3F7F5]"
            >
              {(Object.keys(sep24?.anchor?.depositAssets || {}).length > 0
                ? Object.keys(sep24?.anchor?.depositAssets || {})
                : ["SRT", "USDC", "native"]
              ).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
            <button
              disabled={sep24Busy}
              onClick={launchSep24}
              className="px-3 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-bold text-xs cursor-pointer"
            >
              {sep24Busy ? "Signing in..." : "Launch Ramp"}
            </button>
          </div>

          {sep24Err && (
            <div className="text-xs text-[#F87171] flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" />
              {sep24Err}
            </div>
          )}

          {sep24Session && (
            <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/35 p-3.5 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-[#34D399]">
                <CheckCircle2 className="w-4 h-4" />
                Live Testnet {sep24Session.kind} session ready ({sep24Session.assetCode})
              </div>
              <button
                type="button"
                onClick={() => openExternalUrl(sep24Session.interactiveUrl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold text-xs cursor-pointer"
              >
                Open cash partner test page
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="space-y-2 pt-3 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <span className="mono-label text-[#F59E0B]">
                Mainnet Africa cash partners — not live yet (adapter stage)
              </span>
              <span className="font-mono text-[10px] text-[#9FB3AA]">
                NOT LIVE ON TESTNET
              </span>
            </div>
            {(sep24?.africaMainnetAnchors || []).map((a) => (
              <div
                key={a.name}
                className="flex items-center justify-between bg-[#050908] border border-white/[0.06] rounded-xl px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="font-bold text-[#F3F7F5]">{a.name}</div>
                  <div className="text-[11px] text-[#9FB3AA]">{a.corridor}</div>
                </div>
                <a
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#38BDF8] hover:underline shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Cross-Chain Incoming Quotes (Clearly Labelled Adapter Stage) */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="mono-label text-[#F59E0B]">
              Cross-chain quote previews · mainnet swaps not live yet (adapter stage)
            </div>
            <h2 className="font-bold text-lg text-[#F3F7F5] flex items-center gap-2 mt-0.5">
              <ArrowLeftRight className="w-5 h-5 text-[#F59E0B]" />
              Move Stablecoins Into Stellar (NEAR Intents &amp; Circle CCTP)
            </h2>
          </div>
          <span className="font-mono text-[11px] text-[#9FB3AA]">
            RECIPIENT {shortenStellar(publicKey || "GBEUAHGH...3N3GJ", 4)}
          </span>
        </div>

        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs text-[#9FB3AA] mb-1">
              From Chain / Token
            </label>
            <select
              value={selectedOrigin}
              onChange={(e) => setSelectedOrigin(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-xs text-[#F3F7F5]"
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
              className="w-full px-3 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-xs text-[#F3F7F5]"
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
              Exact Amount to Receive
            </label>
            <input
              type="number"
              min={1}
              value={bridgeUsd}
              onChange={(e) => setBridgeUsd(Number(e.target.value))}
              className="w-full px-3 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-xs font-mono text-[#F3F7F5]"
            />
          </div>
          <button
            disabled={quoting || !selectedOrigin || !selectedDest}
            onClick={runBridgeQuote}
            className="py-2.5 px-4 rounded-xl bg-[#F59E0B] hover:bg-[#F59E0B]/90 disabled:opacity-45 text-[#050908] font-bold text-xs cursor-pointer"
          >
            {quoting ? "Checking Quote..." : "Preview Live Quote"}
          </button>
        </div>

        {quoteErr && (
          <div className="text-xs text-[#F87171] flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4" />
            {quoteErr}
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
              on Stellar
            </div>
            {quoteRes.timeEstimate && (
              <span className="text-[#9FB3AA]">
                Est. ~{quoteRes.timeEstimate}s (quote preview · mainnet adapter)
              </span>
            )}
          </div>
        )}

        {/* Collapsible Circle CCTP v2 Domain 27 Checker (keeps main rails clean) */}
        <details className="pt-3 border-t border-white/[0.08] group">
          <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
            <span className="mono-label">
              Circle CCTP v2 (Stellar Domain 27) · Sandbox Attestation Checker
            </span>
            <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-4 space-y-3">
            <p className="text-xs text-[#9FB3AA]">
              Check a Circle CCTP v2 Testnet burn transaction status via Circle&apos;s
              Iris Sandbox API. Mainnet CCTP execution is adapter-stage.
            </p>
            <div className="flex flex-wrap gap-2">
              <select
                value={cctpDomain}
                onChange={(e) => setCctpDomain(Number(e.target.value))}
                className="px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] text-xs text-[#F3F7F5]"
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
                placeholder="0x burn transaction hash..."
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] text-xs font-mono text-[#F3F7F5]"
              />
              <button
                disabled={cctpBusy}
                onClick={checkCctp}
                className="px-3.5 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] hover:bg-white/[0.06] text-[#F3F7F5] font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                {cctpBusy ? "Checking..." : "Check"}
              </button>
            </div>
            {cctpRes && (
              <pre className="bg-[#050908] border border-white/[0.08] rounded-xl p-3 text-[11px] font-mono text-[#9FB3AA] overflow-x-auto">
                {cctpRes}
              </pre>
            )}
          </div>
        </details>
      </section>
    </div>
  );
}
