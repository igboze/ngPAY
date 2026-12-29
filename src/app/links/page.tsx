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
  Share2,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { fromStroops, shortenStellar } from "@/lib/format";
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
  { label: "Freelancer", w: 60, y: 25, s: 15 },
  { label: "Balanced", w: 50, y: 30, s: 20 },
  { label: "Save More", w: 30, y: 50, s: 20 },
];

export default function LinksPage() {
  const { publicKey, canSign, openWalletModal, executeContractCall } =
    useStellarWallet();
  const { haptic } = useTelegram();

  const [routerId, setRouterId] = useState<string>("");
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [tab, setTab] = useState<"wallet" | "simulate">("wallet");

  const [title, setTitle] = useState("Design Retainer — April");
  const [mode, setMode] = useState<"PayForMe" | "FreelancerInvoice" | "GroupPool">(
    "FreelancerInvoice"
  );
  const [targetXlm, setTargetXlm] = useState(100);
  const [depositXlm, setDepositXlm] = useState(25);
  const [walletPct, setWalletPct] = useState(60);
  const [yieldPct, setYieldPct] = useState(25);
  const [spendPct, setSpendPct] = useState(15);
  const [yieldVault, setYieldVault] = useState(
    "GBM7YLQ23R6PZKBYSEYTZD7EPEPPLZBWXGTQPC7L4PNEG55DGLKFW5GV"
  );
  const [spendSink, setSpendSink] = useState(
    "GAJFGWSRXR7AWFHL4RLK5SI2OR7PSD4SGGC5GRMFGLQNVLL3XXJCETC4"
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<DemoResult | null>(null);
  const [walletTxResult, setWalletTxResult] = useState<{
    linkId: string;
    hash: string;
    explorerUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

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
  }, [loadRouter]);

  const copy = (k: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(k);
    haptic("light");
    setTimeout(() => setCopied(null), 1500);
  };

  const shareLink = async (linkId: string, linkTitle: string) => {
    const url = `${window.location.origin}/pay/${linkId}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `Pay ${linkTitle} — ngPAY Orbit`,
          text: `Pay "${linkTitle}" via ngPAY Orbit`,
          url,
        });
        return;
      } catch {
        // fallback to clipboard copy
      }
    }
    copy(`share-${linkId}`, url);
  };

  const splitSum = walletPct + yieldPct + spendPct;

  const handleWalletCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWalletTxResult(null);

    if (!canSign) {
      openWalletModal();
      return;
    }
    if (splitSum !== 100) {
      setError("Your Wallet, Yield, and Spend percentages must total 100%.");
      return;
    }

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
        yieldVault: yieldVault.trim(),
        spendSink: spendSink.trim(),
      });
      setWalletTxResult({
        linkId: String(res.returnValue ?? ""),
        hash: res.hash,
        explorerUrl: res.explorerUrl,
      });
      haptic("success");
      await loadRouter();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create link");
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
      setError("Your Wallet, Yield, and Spend percentages must total 100%.");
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
        setError(data?.error || "Testnet payment simulation failed.");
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
    else setError(d.error);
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
    else setError(d.error);
  };

  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <div className="mono-label text-[#34D399]">
          Orbit Links · Live on Stellar Testnet
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Create a payment link in seconds.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Share one link with any client or family member. Every payment splits
          automatically into your wallet, yield, and spend destinations.
        </p>
      </div>

      {error && (
        <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 px-4 py-3 text-xs text-[#F87171] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Easy Link Creator */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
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
              Create Payment Link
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
              Quick Split Test
            </button>
          </div>

          <form
            onSubmit={
              tab === "wallet" ? handleWalletCreateLink : runLiveTestnetSplit
            }
            className="space-y-5"
          >
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  Payment title
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={60}
                  placeholder="e.g. Lagos Design Invoice"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-sm text-[#F3F7F5] outline-none focus:border-[#10B981]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  Purpose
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
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-sm text-[#F3F7F5] outline-none focus:border-[#10B981]"
                >
                  <option value="FreelancerInvoice">Freelancer Invoice</option>
                  <option value="PayForMe">Pay-for-Me / Family Request</option>
                  <option value="GroupPool">Group Pool</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                {tab === "wallet"
                  ? "Target amount (XLM · Testnet)"
                  : "Test payment amount (XLM · Testnet)"}
              </label>
              <input
                type="number"
                min={1}
                max={tab === "wallet" ? 100000 : 500}
                value={tab === "wallet" ? targetXlm : depositXlm}
                onChange={(e) =>
                  tab === "wallet"
                    ? setTargetXlm(Number(e.target.value))
                    : setDepositXlm(Number(e.target.value))
                }
                className="w-full sm:w-56 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#F3F7F5] outline-none focus:border-[#10B981]"
              />
            </div>

            {/* Split Bar Editor */}
            <div className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="mono-label text-[#F3F7F5]">
                  How Payments Split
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
                      className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] cursor-pointer transition ${
                        walletPct === p.w && yieldPct === p.y && spendPct === p.s
                          ? "bg-[#10B981]/15 border-[#10B981]/40 text-[#34D399]"
                          : "bg-[#0B1210] border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5]"
                      }`}
                    >
                      {p.label} ({p.w}/{p.y}/{p.s})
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
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase tracking-wider text-[#34D399] mb-1">
                    Yield %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={yieldPct}
                    onChange={(e) => setYieldPct(Number(e.target.value))}
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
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
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
              </div>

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
                      Yield Destination (G...)
                    </label>
                    <input
                      value={yieldVault}
                      onChange={(e) => setYieldVault(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-xs text-[#F3F7F5]"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[10px] text-[#F59E0B] uppercase mb-1">
                      Spend Destination (G...)
                    </label>
                    <input
                      value={spendSink}
                      onChange={(e) => setSpendSink(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-lg bg-[#0B1210] border border-white/[0.1] font-mono text-xs text-[#F3F7F5]"
                    />
                  </div>
                </div>
              </details>
            )}

            <button
              disabled={busy || splitSum !== 100}
              type="submit"
              className={`w-full min-h-[48px] py-3.5 rounded-xl disabled:opacity-45 font-extrabold text-sm cursor-pointer transition ${
                tab === "wallet"
                  ? "bg-[#10B981] hover:bg-[#34D399] text-[#050908]"
                  : "bg-[#F59E0B] hover:bg-[#F59E0B]/90 text-[#050908]"
              }`}
            >
              {busy
                ? tab === "wallet"
                  ? "Creating Payment Link..."
                  : "Creating Link & Testing Split (~15s)..."
                : tab === "wallet"
                ? canSign
                  ? `Create Payment Link · ${shortenStellar(publicKey || "", 4)}`
                  : "Connect Wallet & Create Link"
                : `Test Live ${depositXlm} XLM Split`}
            </button>

            {walletTxResult && (
              <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#34D399]">
                  <CheckCircle2 className="w-4 h-4" />
                  Payment Link #{walletTxResult.linkId} is ready to share!
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <Link
                    href={`/pay/${walletTxResult.linkId}`}
                    className="px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold inline-flex items-center gap-1"
                  >
                    Open Checkout
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => shareLink(walletTxResult.linkId, title)}
                    className="px-3.5 py-2 rounded-lg bg-[#050908] border border-white/[0.12] text-[#F3F7F5] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#34D399]" />
                    {copied === `share-${walletTxResult.linkId}`
                      ? "Link Copied"
                      : "Share Link"}
                  </button>
                  <a
                    href={walletTxResult.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-lg bg-[#050908] text-[#38BDF8] hover:underline font-mono inline-flex items-center gap-1"
                  >
                    Ledger ({shortenStellar(walletTxResult.hash, 5)})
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
          <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#10B981]" />
                Your Shareable Links
              </h2>
              <span className="font-mono text-[11px] text-[#9FB3AA]">
                {links.length} ACTIVE
              </span>
            </div>

            {links.length === 0 ? (
              <p className="text-xs text-[#9FB3AA]">
                Create your first link on the left to get a shareable checkout
                page and QR code.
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
                        onClick={() => shareLink(l.id, l.title)}
                        className="inline-flex items-center gap-1.5 text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
                      >
                        {copied === `share-${l.id}` ? (
                          <Check className="w-3.5 h-3.5 text-[#10B981]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copied === `share-${l.id}` ? "Copied link" : "Share / Copy"}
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

          <details className="glass-panel rounded-2xl p-5 group">
            <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
              <span className="mono-label">
                Advanced: Inspect / Decode W... Address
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
                  Encode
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
