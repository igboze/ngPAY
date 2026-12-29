"use client";

import React, { useEffect, useState } from "react";
import {
  Globe,
  Activity,
  Building2,
  ExternalLink,
  ArrowLeftRight,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { formatNgn, formatUsd, shortenStellar } from "@/lib/format";
import { stellarExpertContractUrl } from "@/lib/stellar-config";

interface OracleData {
  fx: {
    ngnPerUsd: number;
    eurUsd: number | null;
    gbpUsd: number | null;
    source: string;
    oracleContract: string;
  };
  crypto: {
    xlmUsd: number | null;
    usdcUsd: number | null;
    btcUsd: number | null;
    ethUsd: number | null;
    oracleContract: string;
  };
  guardedOnChain: {
    contractId: string | null;
    xlmGuard: {
      median_price?: string;
      spread_bps?: number;
      decimals?: number;
    } | null;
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
    webAuthEndpoint: string | null;
    transferServerSep24: string | null;
    depositAssets: Record<string, { enabled?: boolean; min_amount?: number; max_amount?: number }>;
    withdrawAssets: Record<string, { enabled?: boolean; min_amount?: number; max_amount?: number }>;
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
  const [oracles, setOracles] = useState<OracleData | null>(null);
  const [bridge, setBridge] = useState<BridgeData | null>(null);
  const [sep24, setSep24] = useState<Sep24Data | null>(null);
  const [ngnInput, setNgnInput] = useState(50000);

  // NEAR Intents dry quote state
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
    fetch("/api/oracles")
      .then((r) => r.json())
      .then(setOracles)
      .catch(() => {});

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

    fetch("/api/sep24")
      .then((r) => r.json())
      .then(setSep24)
      .catch(() => {});
  }, []);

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
          originAsset: selectedOrigin,
          destinationAsset: selectedDest,
          destinationDecimals: destObj?.decimals ?? 7,
          exactOutAmount: Number(bridgeUsd),
          recipientStellarAddress:
            "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
          refundAddress: "0x000000000000000000000000000000000000dEaD",
          dry: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuoteErr(data?.error || "Could not quote route");
      } else {
        setQuoteRes(data.quote || data);
      }
    } finally {
      setQuoting(false);
    }
  };

  const ngnPerUsd = oracles?.fx?.ngnPerUsd ?? 1565;
  const xlmUsd = oracles?.crypto?.xlmUsd ?? 0.35;
  const usdEq = ngnInput / ngnPerUsd;
  const xlmEq = xlmUsd > 0 ? usdEq / xlmUsd : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
          <Globe className="w-7 h-7 text-emerald-400" />
          Dual-Oracle FX Guard · Circle CCTP · NEAR Intents · SEP-24
        </h1>
        <p className="text-xs sm:text-sm text-zinc-400 mt-1">
          Live Stellar Testnet Reflector SEP-40 oracles, Circle CCTP Domain 27
          cross-chain USDC arrival, NEAR Intents Tron/BSC/Base liquidity, and
          SEP-24 African fiat anchors.
        </p>
      </div>

      {/* 1. Dual-Oracle FX Guard + NGN Converter */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              ngpay_oracle_guard · Live Reflector Feeds
            </h2>
            {oracles?.guardedOnChain?.contractId && (
              <a
                href={stellarExpertContractUrl(oracles.guardedOnChain.contractId)}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-mono text-emerald-300 inline-flex items-center gap-1"
              >
                {shortenStellar(oracles.guardedOnChain.contractId, 5)}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
            {[
              { k: "USD / NGN", v: formatNgn(ngnPerUsd) },
              { k: "XLM / USD", v: formatUsd(oracles?.crypto?.xlmUsd, 4) },
              { k: "BTC / USD", v: formatUsd(oracles?.crypto?.btcUsd, 0) },
              { k: "ETH / USD", v: formatUsd(oracles?.crypto?.ethUsd, 0) },
            ].map((item) => (
              <div key={item.k} className="rounded-xl bg-black/40 p-3">
                <div className="text-[10px] text-zinc-500">{item.k}</div>
                <div className="font-bold text-white mt-1">{item.v}</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4 space-y-3">
            <div className="text-xs font-semibold text-emerald-200">
              Guarded Naira (₦) → Stellar Dollar / XLM Quote Preview
            </div>
            <div className="flex items-center gap-3">
              <input
                type="number"
                min={1000}
                step={5000}
                value={ngnInput}
                onChange={(e) => setNgnInput(Number(e.target.value))}
                className="w-40 px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm font-bold outline-none"
              />
              <div className="text-xs font-mono text-zinc-200">
                ≈ <strong className="text-emerald-300">{formatUsd(usdEq)} USDC</strong>{" "}
                · <strong className="text-amber-300">{xlmEq.toFixed(1)} XLM</strong>
              </div>
            </div>
            {oracles?.guardedOnChain?.xlmGuard && (
              <div className="text-[11px] font-mono text-emerald-300">
                On-Chain Circuit Breaker Verified (`get_safe_price(&quot;XLM&quot;)` ·
                Spread: {oracles.guardedOnChain.xlmGuard.spread_bps ?? 0} bps ·
                Fresh ✓)
              </div>
            )}
          </div>
        </div>

        {/* 2. SEP-24 Interactive Anchor Discovery */}
        <div className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Building2 className="w-5 h-5 text-amber-400" />
              SEP-24 Interactive Anchor Discovery
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
              {sep24?.anchor?.live ? "SEP-1 / SEP-24 LIVE" : "DISCOVERING"}
            </span>
          </div>

          <div className="rounded-xl bg-black/40 border border-white/10 p-3.5 text-xs space-y-1.5 font-mono">
            <div className="text-zinc-400">
              Testnet Anchor:{" "}
              <span className="text-white">{sep24?.anchor?.domain || "testanchor.stellar.org"}</span>
            </div>
            <div className="text-zinc-400 truncate">
              SEP-24 Server:{" "}
              <span className="text-emerald-300">
                {sep24?.anchor?.transferServerSep24 || "Loading..."}
              </span>
            </div>
            <div className="text-zinc-400">
              Live Deposit Assets:{" "}
              <span className="text-amber-300">
                {Object.keys(sep24?.anchor?.depositAssets || {}).join(", ") || "—"}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-zinc-300">
              Production Africa-to-Global Stellar Corridors
            </div>
            {(sep24?.africaMainnetAnchors || []).map((a) => (
              <div
                key={a.name}
                className="flex items-center justify-between bg-black/35 border border-white/[0.06] rounded-xl px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="font-bold text-white">{a.name}</div>
                  <div className="text-[11px] text-zinc-400">
                    {a.corridor} · {a.standard}
                  </div>
                </div>
                <a
                  href={a.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-400 hover:underline shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Cross-Chain Arrival: Circle CCTP (Domain 27) + NEAR Intents 1Click */}
      <section className="grid lg:grid-cols-12 gap-6">
        {/* Circle CCTP v2 Domain 27 */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Activity className="w-5 h-5 text-sky-400" />
            Circle CCTP v2 → Stellar (Domain 27)
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Burn native USDC on Base, Arbitrum, Ethereum, or Solana and mint
            native Stellar USDC straight into an ngPAY <code>W...</code> muxed
            link with zero wrapped-token risk.
          </p>
          <div className="space-y-2 text-[11px] font-mono">
            {[
              { label: "TokenMessengerMinter", id: bridge?.cctp?.tokenMessengerMinter },
              { label: "MessageTransmitter", id: bridge?.cctp?.messageTransmitter },
              { label: "CctpForwarder", id: bridge?.cctp?.cctpForwarder },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between bg-black/40 rounded-lg px-3 py-2"
              >
                <span className="text-zinc-400">{row.label}</span>
                {row.id && (
                  <a
                    href={stellarExpertContractUrl(row.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-400 hover:underline inline-flex items-center gap-1"
                  >
                    {shortenStellar(row.id, 5)}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* NEAR Intents 1Click (Tron / BSC / Base / ETH -> Stellar) */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-amber-400" />
              Any-Chain → Stellar Live Quote (NEAR Intents 1Click)
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
              Tron · BSC · Base · ETH · SOL → Stellar
            </span>
          </div>
          <p className="text-xs text-zinc-400">
            Live solver routing for African traders holding Tron TRC-20 USDT or
            BSC BEP-20 USDT who want exact Stellar USDC/XLM without touching a CEX.
          </p>

          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                From Chain / Token
              </label>
              <select
                value={selectedOrigin}
                onChange={(e) => setSelectedOrigin(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
              >
                {(bridge?.nearIntents?.origins || []).map((o) => (
                  <option key={o.assetId} value={o.assetId}>
                    {o.chainLabel} · {o.symbol}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                To Stellar Asset
              </label>
              <select
                value={selectedDest}
                onChange={(e) => setSelectedDest(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
              >
                {(bridge?.nearIntents?.stellarDestinations || []).map((d) => (
                  <option key={d.assetId} value={d.assetId}>
                    Stellar · {d.symbol}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Exact Output Amount
              </label>
              <input
                type="number"
                min={1}
                value={bridgeUsd}
                onChange={(e) => setBridgeUsd(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs font-mono outline-none"
              />
            </div>
          </div>

          <button
            disabled={quoting || !selectedOrigin || !selectedDest}
            onClick={runBridgeQuote}
            className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-black font-bold text-xs cursor-pointer"
          >
            {quoting ? "Fetching Live Solver Quote..." : "Get Live EXACT_OUTPUT Quote"}
          </button>

          {quoteErr && (
            <div className="text-xs text-red-300 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-red-400" />
              {quoteErr}
            </div>
          )}

          {quoteRes && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 text-xs font-mono space-y-1">
              <div>
                Send:{" "}
                <strong className="text-amber-300">
                  {quoteRes.amountInFormatted}
                </strong>{" "}
                → Receive Exactly:{" "}
                <strong className="text-emerald-300">
                  {quoteRes.amountOutFormatted}
                </strong>{" "}
                on Stellar
              </div>
              {quoteRes.timeEstimate && (
                <div className="text-[11px] text-zinc-400">
                  Estimated settlement: ~{quoteRes.timeEstimate}s via NEAR Intents Solvers
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
