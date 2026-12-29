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
  CheckCircle2,
  Search,
} from "lucide-react";
import { formatNgn, formatUsd, shortenStellar } from "@/lib/format";
import { stellarExpertContractUrl } from "@/lib/stellar-config";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";

interface GuardFeed {
  median_price?: string;
  primary_price?: string;
  secondary_price?: string;
  spread_bps?: number;
  decimals?: number;
}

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
    webAuthEndpoint: string | null;
    transferServerSep24: string | null;
    depositAssets: Record<string, { enabled?: boolean }>;
    withdrawAssets: Record<string, { enabled?: boolean }>;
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

  // Live SEP-10 + SEP-24 Interactive Session state
  const [sep24Kind, setSep24Kind] = useState<"deposit" | "withdraw">("deposit");
  const [sep24Asset, setSep24Asset] = useState("SRT");
  const [sep24Busy, setSep24Busy] = useState(false);
  const [sep24Session, setSep24Session] = useState<{
    interactiveUrl: string;
    transactionId: string;
    account?: string;
    kind: string;
    assetCode: string;
  } | null>(null);
  const [sep24Err, setSep24Err] = useState<string | null>(null);

  // Circle CCTP v2 Iris Attestation Checker
  const [cctpDomain, setCctpDomain] = useState(0);
  const [cctpTxHash, setCctpTxHash] = useState("");
  const [cctpBusy, setCctpBusy] = useState(false);
  const [cctpRes, setCctpRes] = useState<string | null>(null);

  // NEAR Intents quote state
  const [selectedOrigin, setSelectedOrigin] = useState("");
  const [selectedDest, setSelectedDest] = useState("");
  const [bridgeUsd, setBridgeUsd] = useState(25);
  const [refundAddr, setRefundAddr] = useState(
    "0x000000000000000000000000000000000000dEaD"
  );
  const [quoteRes, setQuoteRes] = useState<{
    amountInFormatted?: string;
    amountOutFormatted?: string;
    timeEstimate?: number;
    depositAddress?: string;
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
        // Real client-signed SEP-10 WebAuth -> SEP-24 Interactive!
        const chRes = await fetch("/api/sep24", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "sep10_challenge",
            account: publicKey,
          }),
        });
        const ch = await chRes.json();
        if (!chRes.ok) throw new Error(ch.error || "SEP-10 challenge failed");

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
        if (!startRes.ok) throw new Error(session.error || "SEP-24 start failed");
        setSep24Session({ ...session, account: publicKey });
        haptic("success");
      } else {
        // Instant Testnet SEP-10 + SEP-24 demo session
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
        if (!res.ok) throw new Error(session.error || "SEP-24 launch failed");
        setSep24Session(session);
        haptic("success");
      }
    } catch (err) {
      setSep24Err(err instanceof Error ? err.message : "SEP-24 launch failed");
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
      setCctpRes(JSON.stringify(json.data || json, null, 2).slice(0, 500));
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
          refundAddress: refundAddr.trim(),
          dry: !bridge.nearIntents.liveDepositEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuoteErr(data?.error || "Could not quote route");
      } else {
        setQuoteRes(data.quote || data);
        haptic("success");
      }
    } finally {
      setQuoting(false);
    }
  };

  const ngnPerUsd = oracles?.fx?.ngnPerUsd ?? 1450;
  const xlmUsd = oracles?.crypto?.xlmUsd ?? 0.11;
  const usdEq = ngnInput / ngnPerUsd;
  const xlmEq = xlmUsd > 0 ? usdEq / xlmUsd : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
          <Globe className="w-7 h-7 text-emerald-400" />
          Dual-Oracle FX Guard · SEP-10/24 · Circle CCTP · NEAR Intents
        </h1>
        <p className="text-xs sm:text-sm text-zinc-400 mt-1">
          Live Stellar Testnet Reflector SEP-40 oracles + dual-source circuit
          breaker, live SEP-10/SEP-24 interactive ramp launcher, Circle CCTP v2
          Iris Sandbox attestation lookup, and NEAR Intents cross-chain quotes.
        </p>
      </div>

      {/* 1. Dual-Oracle FX Guard + NGN Converter */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              ngpay_oracle_guard · Live Dual-Source Feeds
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

          <div className="grid grid-cols-3 gap-2 text-xs font-mono">
            {[
              { k: "USD / NGN", v: formatNgn(ngnPerUsd) },
              { k: "EUR / USD", v: formatUsd(oracles?.fx?.eurUsd, 4) },
              { k: "GBP / USD", v: formatUsd(oracles?.fx?.gbpUsd, 4) },
              { k: "XLM / USD", v: formatUsd(oracles?.crypto?.xlmUsd, 4) },
              { k: "BTC / USD", v: formatUsd(oracles?.crypto?.btcUsd, 0) },
              { k: "ETH / USD", v: formatUsd(oracles?.crypto?.ethUsd, 0) },
            ].map((item) => (
              <div key={item.k} className="rounded-xl bg-black/40 p-2.5">
                <div className="text-[10px] text-zinc-500">{item.k}</div>
                <div className="font-bold text-white mt-0.5">{item.v}</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4 space-y-2.5">
            <div className="text-xs font-semibold text-emerald-200">
              Guarded Naira (₦) → Stellar Dollar / XLM Quote
            </div>
            <div className="flex flex-wrap items-center gap-3">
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
            <div className="grid sm:grid-cols-2 gap-2 pt-1 text-[11px] font-mono">
              {oracles?.guardedOnChain?.xlmGuard && (
                <div className="bg-black/40 rounded-lg px-2.5 py-1.5 text-emerald-300">
                  XLM Guard: spread {oracles.guardedOnChain.xlmGuard.spread_bps ?? 0} bps ✓
                </div>
              )}
              {oracles?.guardedOnChain?.eurGuard && (
                <div className="bg-black/40 rounded-lg px-2.5 py-1.5 text-emerald-300">
                  EUR Guard: spread {oracles.guardedOnChain.eurGuard.spread_bps ?? 0} bps ✓
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 2. Live SEP-10 + SEP-24 Interactive Ramp Launcher */}
        <div className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Building2 className="w-5 h-5 text-amber-400" />
              Live SEP-10 + SEP-24 Interactive Ramp
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
              {sep24?.anchor?.live ? "LIVE ON TESTNET" : "DISCOVERING"}
            </span>
          </div>

          <div className="rounded-xl bg-black/40 border border-white/10 p-3 text-xs space-y-1 font-mono">
            <div className="text-zinc-400">
              Anchor:{" "}
              <span className="text-white">
                {sep24?.anchor?.domain || "testanchor.stellar.org"}
              </span>
            </div>
            <div className="text-zinc-400">
              Assets:{" "}
              <span className="text-amber-300">
                {Object.keys(sep24?.anchor?.depositAssets || {}).join(", ") || "SRT, USDC, native"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <select
              value={sep24Kind}
              onChange={(e) =>
                setSep24Kind(e.target.value as "deposit" | "withdraw")
              }
              className="px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs"
            >
              <option value="deposit">Deposit (On-Ramp)</option>
              <option value="withdraw">Withdraw (Off-Ramp)</option>
            </select>
            <select
              value={sep24Asset}
              onChange={(e) => setSep24Asset(e.target.value)}
              className="px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono"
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
              className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-bold text-xs cursor-pointer"
            >
              {sep24Busy ? "Auth SEP-10..." : "Launch SEP-24"}
            </button>
          </div>

          {sep24Err && (
            <div className="text-xs text-red-300 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-red-400" />
              {sep24Err}
            </div>
          )}

          {sep24Session && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/35 p-3.5 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                Live SEP-10 Authenticated &amp; SEP-24 Session Ready!
              </div>
              <div className="font-mono text-[11px] text-zinc-300">
                Tx ID: {sep24Session.transactionId} · {sep24Session.kind.toUpperCase()}{" "}
                {sep24Session.assetCode}
              </div>
              <button
                type="button"
                onClick={() => openExternalUrl(sep24Session.interactiveUrl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 text-black font-bold text-xs cursor-pointer"
              >
                Open Interactive Anchor Webview
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="space-y-1.5 pt-1">
            <div className="text-[11px] font-semibold text-zinc-400">
              Mainnet Africa Corridors (Production Adapters)
            </div>
            {(sep24?.africaMainnetAnchors || []).map((a) => (
              <div
                key={a.name}
                className="flex items-center justify-between bg-black/35 border border-white/[0.06] rounded-xl px-3 py-2 text-xs"
              >
                <div>
                  <div className="font-bold text-white">{a.name}</div>
                  <div className="text-[10px] text-zinc-400">{a.corridor}</div>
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

      {/* 3. Circle CCTP v2 (Domain 27) + NEAR Intents 1Click */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Activity className="w-5 h-5 text-sky-400" />
            Circle CCTP v2 → Stellar (Domain 27)
          </h2>
          <div className="space-y-1.5 text-[11px] font-mono">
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

          {/* Live Circle Iris Sandbox Attestation Lookup */}
          <div className="pt-2 border-t border-white/[0.06] space-y-2">
            <div className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5" />
              Live Circle Iris v2 Attestation Lookup
            </div>
            <div className="flex gap-2">
              <select
                value={cctpDomain}
                onChange={(e) => setCctpDomain(Number(e.target.value))}
                className="px-2.5 py-2 rounded-xl bg-black/50 border border-white/10 text-xs"
              >
                {(bridge?.cctp?.sourceDomains || []).map((d) => (
                  <option key={d.domain} value={d.domain}>
                    {d.name} (D{d.domain})
                  </option>
                ))}
              </select>
              <input
                value={cctpTxHash}
                onChange={(e) => setCctpTxHash(e.target.value)}
                placeholder="0x burn tx hash..."
                className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono"
              />
              <button
                disabled={cctpBusy}
                onClick={checkCctp}
                className="px-3 py-2 rounded-xl bg-sky-500 text-black font-bold text-xs cursor-pointer"
              >
                {cctpBusy ? "..." : "Check"}
              </button>
            </div>
            {cctpRes && (
              <pre className="bg-black/60 rounded-xl p-2.5 text-[10px] font-mono text-zinc-300 overflow-x-auto">
                {cctpRes}
              </pre>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-amber-400" />
              Any-Chain → Stellar Live Quote (NEAR Intents 1Click)
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
              Recipient: {shortenStellar(publicKey || "GBEUAHGH...3N3GJ", 4)}
            </span>
          </div>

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

          <div className="flex flex-wrap items-center gap-3">
            <input
              value={refundAddr}
              onChange={(e) => setRefundAddr(e.target.value)}
              placeholder="Origin chain refund address"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono"
            />
            <button
              disabled={quoting || !selectedOrigin || !selectedDest}
              onClick={runBridgeQuote}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-black font-bold text-xs cursor-pointer"
            >
              {quoting ? "Fetching Live Quote..." : "Get Live EXACT_OUTPUT Quote"}
            </button>
          </div>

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
              {quoteRes.depositAddress && (
                <div className="text-sky-300 break-all">
                  Deposit Address: {quoteRes.depositAddress}
                </div>
              )}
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
