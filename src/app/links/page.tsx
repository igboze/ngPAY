"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Link2,
  Copy,
  Check,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  Wallet,
  ArrowUpRight,
  ChevronDown,
  Play,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { formatNgn, formatUsd, fromStroops, shortenStellar, xlmFiatEquivalent } from "@/lib/format";
import { validateGAddress } from "@/lib/human-error";
import { humanizeError } from "@/lib/human-error";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";

interface LinkItem {
  id: string;
  owner: string;
  title: string;
  target_amount: string;
  funded_amount: string;
  contributions: number;
  split_wallet_bps: number;
  split_yield_bps: number;
  split_spend_bps: number;
  active: boolean;
  muxedAddress: string;
}

interface DemoResult {
  linkId: string;
  muxedAddress: string;
  registerTx: { hash: string; explorerUrl: string };
  depositMuxedTx: { hash: string; explorerUrl: string };
  split: {
    total_amount: string;
    to_wallet: string;
    to_yield: string;
    to_spend: string;
  };
}

const PRESETS = [
  { label: "Freelancer (60 / 25 / 15)", w: 60, y: 25, s: 15 },
  { label: "Balanced (50 / 30 / 20)", w: 50, y: 30, s: 20 },
  { label: "Savings First (30 / 50 / 20)", w: 30, y: 50, s: 20 },
];

export default function LinksPage() {
  const { publicKey, canSign, createDemoWallet, executeContractCall } =
    useStellarWallet();
  const { haptic } = useTelegram();

  const [routerId, setRouterId] = useState<string>("");
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [tab, setTab] = useState<"wallet" | "simulate">("wallet");

  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"PayForMe" | "FreelancerInvoice" | "GroupPool">(
    "FreelancerInvoice"
  );
  const [targetXlm, setTargetXlm] = useState(100);
  const [depositXlm, setDepositXlm] = useState(25);
  const [walletPct, setWalletPct] = useState(60);
  const [yieldPct, setYieldPct] = useState(25);
  const [spendPct, setSpendPct] = useState(15);
  const [yieldVault, setYieldVault] = useState("");
  const [spendSink, setSpendSink] = useState("");
  const [xlmUsd, setXlmUsd] = useState(0.11);
  const [ngnPerUsd, setNgnPerUsd] = useState(1400);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<DemoResult | null>(null);
  const [walletTxResult, setWalletTxResult] = useState<{
    linkId: string;
    hash: string;
    explorerUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // Advanced address inspector state (collapsed by default)
  const [muxedIdInput, setMuxedIdInput] = useState("1001");
  const [encodedW, setEncodedW] = useState<{ wAddress: string; qrDataUrl?: string } | null>(null);
  const [decodeInput, setDecodeInput] = useState("");
  const [decodedResult, setDecodedResult] = useState<{
    contractId: string;
    muxedId: string;
  } | null>(null);

  const loadRouter = useCallback(async () => {
    const res = await fetch("/api/router");
    const data = await res.json();
    if (data?.routerContractId) setRouterId(data.routerContractId);
    if (data?.links) setLinks(data.links);
  }, []);

  useEffect(() => {
    loadRouter();
    fetch("/api/oracles").then((r) => r.json()).then((o) => {
      if (o?.crypto?.xlmUsd) setXlmUsd(o.crypto.xlmUsd);
      if (o?.fx?.ngnPerUsd) setNgnPerUsd(o.fx.ngnPerUsd);
    }).catch(() => {});
  }, [loadRouter]);

  const loadExample = () => {
    setTitle("Design Retainer — April (example)");
    setTargetXlm(100); setDepositXlm(25);
    setWalletPct(60); setYieldPct(25); setSpendPct(15);
  };

  const copy = (k: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(k);
    haptic("light");
    setTimeout(() => setCopied(null), 1500);
  };

  const splitSum = walletPct + yieldPct + spendPct;

  const handleWalletCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWalletTxResult(null);
    if (splitSum !== 100) {
      setError("Your Wallet, Savings, and Spend percentages must total 100%.");
      return;
    }
    const savingsDest = yieldVault.trim() || publicKey || "";
    const spendDest = spendSink.trim() || publicKey || "";
    const addrErr = validateGAddress(savingsDest) || validateGAddress(spendDest);
    if (addrErr) { setError(addrErr); return; }
    if (!window.confirm(
      `Create payment link "${title || "Untitled"}" for ${formatUsd(targetXlm * xlmUsd)} (${formatNgn(targetXlm * xlmUsd * ngnPerUsd)} · ${targetXlm} XLM Testnet)?\n` +
      `Split ${walletPct}% wallet · ${yieldPct}% savings · ${spendPct}% spend.\n` +
      `Savings goes to ${shortenStellar(savingsDest, 6)}, spend to ${shortenStellar(spendDest, 6)}. Fee: $0.00 (Testnet demo).`
    )) return;
    setBusy(true);
    try {
      const res = await executeContractCall({
        operation: "router_register_link",
        mode,
        title,
        targetXlm: Number(targetXlm),
        splitWalletBps: walletPct * 100,
        splitYieldBps: yieldPct * 100,
        splitSpendBps: spendPct * 100,
        yieldVault: savingsDest,
        spendSink: spendDest,
      });
      setWalletTxResult({
        linkId: String(res.returnValue ?? ""),
        hash: res.hash,
        explorerUrl: res.explorerUrl,
      });
      haptic("success");
      await loadRouter();
    } catch (err) {
      setError(humanizeError(err));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const runLiveTestnetSplit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDemoResult(null);
    if (splitSum !== 100) {
      setError("Your Wallet, Savings, and Spend percentages must total 100%.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/router", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "demo_register_and_deposit",
          title,
          mode,
          depositXlm: Number(depositXlm),
          splitWalletBps: walletPct * 100,
          splitYieldBps: yieldPct * 100,
          splitSpendBps: spendPct * 100,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(humanizeError(data?.error));
        haptic("error");
        return;
      }
      setDemoResult(data);
      setDecodeInput(data.muxedAddress);
      haptic("success");
      await loadRouter();
    } finally {
      setBusy(false);
    }
  };

  const handleEncode = async () => {
    if (!routerId) return;
    setError(null);
    const res = await fetch("/api/router", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "encode_muxed",
        contractId: routerId,
        muxedId: muxedIdInput,
      }),
    });
    const d = await res.json();
    if (res.ok) setEncodedW(d);
    else setError(humanizeError(d.error));
  };

  const handleDecode = async () => {
    if (!decodeInput.trim()) return;
    setError(null);
    const res = await fetch("/api/router", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "decode_muxed",
        wAddress: decodeInput.trim(),
      }),
    });
    const d = await res.json();
    if (res.ok) setDecodedResult(d);
    else setError(humanizeError(d.error));
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="mono-label text-[#34D399]">
            Orbit Links · Live on Stellar Testnet
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
            One payment link that splits itself.
          </h1>
          <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
            Send one link to any client or family member. When they pay, the
            transfer automatically splits into your wallet (spendable), savings, and spending
            destinations in one settlement — powered by Stellar&apos;s{" "}
            <span className="font-mono text-[#F3F7F5]">W...</span> muxed
            addresses (CAP-84).
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 px-4 py-3 text-xs text-[#F87171] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Create & Route Form */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-6">
          <div className="flex items-center gap-1.5 bg-[#050908] p-1 rounded-xl border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setTab("wallet")}
              className={`flex-1 py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                tab === "wallet"
                  ? "bg-[#10B981] text-[#050908]"
                  : "text-[#9FB3AA] hover:text-[#F3F7F5]"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              Create a link
            </button>
            <button
              type="button"
              onClick={() => setTab("simulate")}
              className={`flex-1 py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                tab === "simulate"
                  ? "bg-[#F59E0B] text-[#050908]"
                  : "text-[#9FB3AA] hover:text-[#F3F7F5]"
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              See how splitting works (test)
            </button>
          </div>

          <form
            onSubmit={
              tab === "wallet" ? handleWalletCreateLink : runLiveTestnetSplit
            }
            className="space-y-5"
          >
            {tab === "wallet" && !canSign && (
              <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/30 p-3.5 text-xs text-[#F3F7F5] flex flex-wrap items-center justify-between gap-3">
                <span className="text-[#9FB3AA]">
                  You'll connect a Stellar wallet to create this — about 30
                  seconds. No wallet? Start the free Testnet wallet (test
                  money only, no sign-up).
                </span>
                <button
                  type="button"
                  onClick={createDemoWallet}
                  className="px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold text-xs cursor-pointer shrink-0"
                >
                  Start free Testnet wallet
                </button>
              </div>
            )}

            <div className="flex justify-end">
              <button type="button" onClick={loadExample} className="text-xs font-semibold text-[#34D399] hover:underline cursor-pointer">
                Load example
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  What is this payment for?
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={60}
                  placeholder="e.g. Lagos Design Invoice"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-sm text-[#F3F7F5] outline-none focus:border-[#10B981]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  Link Type
                </label>
                <select
                  value={mode}
                  onChange={(e) =>
                    setMode(
                      e.target.value as
                        | "PayForMe"
                        | "FreelancerInvoice"
                        | "GroupPool"
                    )
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-sm text-[#F3F7F5] outline-none focus:border-[#10B981]"
                >
                  <option value="FreelancerInvoice">Freelancer Invoice</option>
                  <option value="PayForMe">Pay-for-Me / Diaspora Request</option>
                  <option value="GroupPool">Group Pool</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                {tab === "wallet"
                  ? "Target amount (USD · Testnet demo)"
                  : "Test payment amount (USD · Testnet demo)"}
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={Number(((tab === "wallet" ? targetXlm : depositXlm) * xlmUsd).toFixed(2))}
                onChange={(e) => {
                  const xlm = xlmUsd > 0 ? Math.max(0, Number(e.target.value) / xlmUsd) : 0;
                  if (tab === "wallet") setTargetXlm(xlm); else setDepositXlm(xlm);
                }}
                className="w-full sm:w-56 px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#F3F7F5] outline-none focus:border-[#10B981]"
              />
              <div className="text-[11px] font-mono text-[#9FB3AA] mt-1">
                = {(tab === "wallet" ? targetXlm : depositXlm).toFixed(2)} XLM · {formatNgn((tab === "wallet" ? targetXlm : depositXlm) * xlmUsd * ngnPerUsd)} at 1 XLM ≈ {formatUsd(xlmUsd, 4)}
              </div>
            </div>

            {/* Signature Split Bar Editor */}
            <div className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="mono-label text-[#F3F7F5]">
                  Auto-Split Rules
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setWalletPct(p.w);
                        setYieldPct(p.y);
                        setSpendPct(p.s);
                      }}
                      className="px-2 py-1 rounded-md bg-[#0B1210] hover:bg-white/[0.08] border border-white/[0.08] font-mono text-[10px] text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
                    >
                      {p.w}/{p.y}/{p.s}
                    </button>
                  ))}
                </div>
              </div>

              <SplitBar
                walletPct={walletPct}
                yieldPct={yieldPct}
                spendPct={spendPct}
              />

              <div className="grid grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-[#10B981] mb-1">
                    Wallet %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={walletPct}
                    onChange={(e) => setWalletPct(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-[#34D399] mb-1">
                    Savings %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={yieldPct}
                    onChange={(e) => setYieldPct(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-[#F59E0B] mb-1">
                    Spend %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={spendPct}
                    onChange={(e) => setSpendPct(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
              </div>

              <p className="text-[11px] text-[#9FB3AA]">
                Savings slice: routed to the savings destination you choose. No
                yield is promised today — if a yield product is added, its
                source, rate, and risk will be stated here first.
              </p>
              {splitSum !== 100 && (
                <div className="text-xs font-mono text-[#F59E0B]">
                  Current total: {splitSum}% — adjust to 100% to continue.
                </div>
              )}
            </div>

            {tab === "wallet" && (
              <details className="rounded-xl bg-[#050908] border border-white/[0.06] px-4 py-3 group">
                <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
                  <span>Custom destination wallets (optional)</span>
                  <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="grid sm:grid-cols-2 gap-3 pt-3">
                  <div>
                    <label className="block font-mono text-[10px] text-[#34D399] uppercase mb-1">
                      Savings destination (G... — blank = your wallet)
                    </label>
                    <input
                      value={yieldVault}
                      onChange={(e) => setYieldVault(e.target.value)}
                      placeholder="G... (optional)"
                      className="w-full px-3 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-xs text-[#F3F7F5]"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[10px] text-[#F59E0B] uppercase mb-1">
                      Spend destination (G... — blank = your wallet)
                    </label>
                    <input
                      value={spendSink}
                      onChange={(e) => setSpendSink(e.target.value)}
                      placeholder="G... (optional)"
                      className="w-full px-3 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-xs text-[#F3F7F5]"
                    />
                  </div>
                </div>
              </details>
            )}

            <button
              disabled={busy || splitSum !== 100 || (tab === "wallet" && !canSign)}
              type="submit"
              className={`w-full py-3.5 rounded-xl disabled:opacity-45 font-extrabold text-sm cursor-pointer transition ${
                tab === "wallet"
                  ? "bg-[#10B981] hover:bg-[#34D399] text-[#050908]"
                  : "bg-[#F59E0B] hover:bg-[#F59E0B]/90 text-[#050908]"
              }`}
            >
              {busy
                ? tab === "wallet"
                  ? "Creating Orbit Link on Stellar Testnet..."
                  : "Creating Link & Routing Live Testnet Payment (~15s)..."
                : tab === "wallet"
                ? `Create Orbit Link${publicKey ? ` · ${shortenStellar(publicKey, 4)}` : ""}`
                : `Try test split — ${formatUsd(depositXlm * xlmUsd)} (${depositXlm.toFixed(1)} XLM)`}
            </button>

            {walletTxResult && (
              <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#34D399]">
                  <CheckCircle2 className="w-4 h-4" />
                  Orbit Link #{walletTxResult.linkId} is live on Stellar Testnet.
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link
                    href={`/pay/${walletTxResult.linkId}`}
                    className="px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold inline-flex items-center gap-1"
                  >
                    Open Shareable Checkout (/pay/{walletTxResult.linkId})
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                  <a
                    href={walletTxResult.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-lg bg-[#050908] text-[#38BDF8] hover:underline font-mono inline-flex items-center gap-1"
                  >
                    Verify on ledger ({shortenStellar(walletTxResult.hash, 5)})
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}

            {demoResult && (
              <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-bold text-[#34D399]">
                    <CheckCircle2 className="w-4 h-4" />
                    Paid &amp; Split Instantly — Link #{demoResult.linkId}
                  </span>
                  <Link
                    href={`/pay/${demoResult.linkId}`}
                    className="text-[#F59E0B] hover:underline font-semibold"
                  >
                    Open Checkout →
                  </Link>
                </div>

                <SplitBar
                  walletPct={walletPct}
                  yieldPct={yieldPct}
                  spendPct={spendPct}
                  amounts={{
                    wallet: `${fromStroops(demoResult.split.to_wallet).toFixed(1)} XLM`,
                    yield: `${fromStroops(demoResult.split.to_yield).toFixed(1)} XLM`,
                    spend: `${fromStroops(demoResult.split.to_spend).toFixed(1)} XLM`,
                  }}
                />

                <div className="flex flex-wrap gap-4 pt-1 font-mono text-[11px]">
                  <a
                    href={demoResult.registerTx.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                  >
                    Link Receipt ({shortenStellar(demoResult.registerTx.hash, 5)})
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={demoResult.depositMuxedTx.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                  >
                    Split Receipt ({shortenStellar(demoResult.depositMuxedTx.hash, 5)})
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}
          </form>
        </div>

        {/* Right: Active Shareable Orbit Links */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#10B981]" />
                Active Orbit Links
              </h2>
              <span className="font-mono text-[11px] text-[#9FB3AA]">
                {links.length} ON LEDGER
              </span>
            </div>

            {links.length === 0 ? (
              <p className="text-xs text-[#9FB3AA]">
                Create your first Orbit Link on the left to generate a shareable
                checkout page and QR code.
              </p>
            ) : (
              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {links.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          href={`/pay/${l.id}`}
                          className="font-bold text-sm text-[#F3F7F5] hover:text-[#34D399] inline-flex items-center gap-1"
                        >
                          {l.title}
                          <ArrowUpRight className="w-3.5 h-3.5 text-[#10B981]" />
                        </Link>
                        <div className="font-mono text-[11px] text-[#9FB3AA]">
                          LINK #{l.id} · {l.contributions} PAYMENT
                          {l.contributions === 1 ? "" : "S"}
                        </div>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#34D399] shrink-0">
                        {fromStroops(l.funded_amount).toFixed(1)} XLM
                      </span>
                    </div>

                    <SplitBar
                      compact
                      walletPct={l.split_wallet_bps / 100}
                      yieldPct={l.split_yield_bps / 100}
                      spendPct={l.split_spend_bps / 100}
                    />

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          copy(
                            `url-${l.id}`,
                            `${window.location.origin}/pay/${l.id}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
                      >
                        {copied === `url-${l.id}` ? (
                          <Check className="w-3.5 h-3.5 text-[#10B981]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copied === `url-${l.id}` ? "Copied link" : "Copy checkout URL"}
                      </button>
                      <Link
                        href={`/pay/${l.id}`}
                        className="font-semibold text-[#34D399] hover:underline"
                      >
                        Open checkout →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Collapsible Advanced W... Address Inspector (keeps main view clean) */}
          <details className="glass-panel rounded-2xl p-5 group">
            <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
              <span className="mono-label">
                Advanced: Inspect / Decode W... Address (CAP-84)
              </span>
              <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4 space-y-4">
              <div className="flex gap-2">
                <input
                  value={muxedIdInput}
                  onChange={(e) => setMuxedIdInput(e.target.value)}
                  placeholder="Link ID (e.g. 1001)"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] text-xs font-mono text-[#F3F7F5] outline-none"
                />
                <button
                  type="button"
                  onClick={handleEncode}
                  className="px-3.5 py-2 rounded-xl bg-[#10B981] text-[#050908] font-bold text-xs cursor-pointer"
                >
                  Encode W...
                </button>
              </div>
              {encodedW && (
                <div className="bg-[#050908] border border-white/[0.08] rounded-xl p-3 space-y-2 text-xs">
                  {encodedW.qrDataUrl && (
                    <img
                      src={encodedW.qrDataUrl}
                      alt="Orbit Link QR"
                      className="w-28 h-28 mx-auto rounded-lg bg-white p-1"
                    />
                  )}
                  <div className="font-mono break-all text-[#F59E0B] text-[11px]">
                    {encodedW.wAddress}
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-2 border-t border-white/[0.06]">
                <input
                  value={decodeInput}
                  onChange={(e) => setDecodeInput(e.target.value)}
                  placeholder="Paste W... address to verify"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] text-xs font-mono text-[#F3F7F5] outline-none"
                />
                <button
                  type="button"
                  onClick={handleDecode}
                  className="px-3.5 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] text-[#F3F7F5] text-xs font-bold cursor-pointer"
                >
                  Decode
                </button>
              </div>
              {decodedResult && (
                <div className="bg-[#050908] rounded-xl p-3 text-[11px] font-mono space-y-1">
                  <div className="text-[#9FB3AA]">
                    Contract:{" "}
                    <span className="text-[#34D399]">
                      {decodedResult.contractId}
                    </span>
                  </div>
                  <div className="text-[#9FB3AA]">
                    Link ID:{" "}
                    <span className="text-[#F59E0B]">
                      #{decodedResult.muxedId}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
