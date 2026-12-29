"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Link2,
  Sparkles,
  Copy,
  Check,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  Layers,
  Code2,
} from "lucide-react";
import { fromStroops, shortenStellar } from "@/lib/format";
import { stellarExpertContractUrl } from "@/lib/stellar-config";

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
  accounts: {
    owner: string;
    payer: string;
    yieldVault: string;
    spendSink: string;
  };
  registerTx: { hash: string; explorerUrl: string };
  depositMuxedTx: { hash: string; explorerUrl: string };
  split: {
    total_amount: string;
    to_wallet: string;
    to_yield: string;
    to_spend: string;
  };
}

export default function LinksPage() {
  const [routerId, setRouterId] = useState<string>("");
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [title, setTitle] = useState("Lagos Freelancer Split Invoice");
  const [mode, setMode] = useState<"PayForMe" | "FreelancerInvoice" | "GroupPool">(
    "FreelancerInvoice"
  );
  const [depositXlm, setDepositXlm] = useState(25);
  const [walletPct, setWalletPct] = useState(30);
  const [yieldPct, setYieldPct] = useState(40);
  const [spendPct, setSpendPct] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoResult, setDemoResult] = useState<DemoResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // CAP-84 Encoder/Decoder Workbench state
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
    setTimeout(() => setCopied(null), 1500);
  };

  const runLiveMuxedDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDemoResult(null);
    if (walletPct + yieldPct + spendPct !== 100) {
      setError("Split percentages must add up to exactly 100%.");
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
        setError(data?.error || "Testnet execution failed.");
        return;
      }
      setDemoResult(data);
      setDecodeInput(data.muxedAddress);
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <Link2 className="w-7 h-7 text-emerald-400" />
            CAP-84 <code className="text-amber-400">W...</code> Muxed Payment Router
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            One deployed Soroban v30 contract mints millions of deterministic{" "}
            <code>W...</code> payment &amp; freelancer invoice deposit addresses
            with atomic Wallet / Yield / Spend splits.
          </p>
        </div>
        {routerId && (
          <a
            href={stellarExpertContractUrl(routerId)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-xs font-mono text-emerald-300"
          >
            {shortenStellar(routerId, 6)} <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Live On-Chain Register + CAP-84 deposit_muxed Runner */}
        <form
          onSubmit={runLiveMuxedDemo}
          className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-400" />
              Run Real Stellar Testnet CAP-84 Split
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
              No Wallet Extension Needed
            </span>
          </div>

          <p className="text-xs text-zinc-400 leading-relaxed">
            Clicking below funds fresh Stellar Testnet accounts via Friendbot,
            invokes <code>register_link</code> on <code>ngpay_router</code>,
            derives its Protocol 30 CAP-84 <strong><code>W...</code></strong>{" "}
            address, and executes <code>deposit_muxed</code> splitting XLM SAC
            atomically in one transaction.
          </p>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Payment Link Title
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={60}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Link Mode
              </label>
              <select
                value={mode}
                onChange={(e) =>
                  setMode(
                    e.target.value as "PayForMe" | "FreelancerInvoice" | "GroupPool"
                  )
                }
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm outline-none"
              >
                <option value="FreelancerInvoice">Freelancer Invoice (Auto-Split)</option>
                <option value="PayForMe">Pay-for-Me / Diaspora Request</option>
                <option value="GroupPool">Group Shared Pool</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-zinc-400 mb-1">
              Testnet Deposit Amount (XLM SAC)
            </label>
            <input
              type="number"
              min={1}
              max={500}
              value={depositXlm}
              onChange={(e) => setDepositXlm(Number(e.target.value))}
              className="w-full sm:w-52 px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono outline-none"
            />
          </div>

          {/* 3-Way Split Allocation */}
          <div className="grid grid-cols-3 gap-3 bg-black/35 p-4 rounded-xl border border-white/[0.06]">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Owner Wallet %
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={walletPct}
                onChange={(e) => setWalletPct(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg bg-black/60 border border-white/10 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-emerald-300 mb-1">
                Yield Vault %
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={yieldPct}
                onChange={(e) => setYieldPct(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg bg-black/60 border border-white/10 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-amber-300 mb-1">
                Spend / Card Sink %
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={spendPct}
                onChange={(e) => setSpendPct(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg bg-black/60 border border-white/10 font-mono text-sm"
              />
            </div>
          </div>

          <button
            disabled={busy}
            type="submit"
            className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-extrabold text-sm cursor-pointer"
          >
            {busy
              ? "Funding Friendbot + Executing 2 Live Soroban Testnet Txs (~15s)..."
              : "Execute Real CAP-84 W... Register + Atomic Split on Testnet"}
          </button>

          {demoResult && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                Confirmed On-Chain! Link #{demoResult.linkId} Routed via W...
              </div>
              <div className="bg-black/50 rounded-xl p-3 font-mono flex items-center justify-between gap-2">
                <span className="truncate text-amber-300">
                  {demoResult.muxedAddress}
                </span>
                <button
                  type="button"
                  onClick={() => copy("waddr", demoResult.muxedAddress)}
                  className="text-emerald-400 shrink-0 cursor-pointer"
                >
                  {copied === "waddr" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-center">
                <div className="bg-black/40 rounded-lg p-2">
                  <div className="text-white font-bold">
                    {fromStroops(demoResult.split.to_wallet).toFixed(2)} XLM
                  </div>
                  <div className="text-[10px] text-zinc-400">Owner Wallet</div>
                </div>
                <div className="bg-black/40 rounded-lg p-2">
                  <div className="text-emerald-400 font-bold">
                    {fromStroops(demoResult.split.to_yield).toFixed(2)} XLM
                  </div>
                  <div className="text-[10px] text-zinc-400">Yield Vault</div>
                </div>
                <div className="bg-black/40 rounded-lg p-2">
                  <div className="text-amber-300 font-bold">
                    {fromStroops(demoResult.split.to_spend).toFixed(2)} XLM
                  </div>
                  <div className="text-[10px] text-zinc-400">Spend Sink</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href={demoResult.registerTx.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-sky-400 hover:underline font-mono"
                >
                  Tx 1: register_link ({shortenStellar(demoResult.registerTx.hash, 5)})
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={demoResult.depositMuxedTx.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-300 hover:underline font-mono"
                >
                  Tx 2: deposit_muxed ({shortenStellar(demoResult.depositMuxedTx.hash, 5)})
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          )}
        </form>

        {/* Right: CAP-84 W... Address Workbench */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Code2 className="w-4 h-4 text-amber-400" />
              CAP-84 <code>W...</code> Address Workbench
            </h3>
            <p className="text-xs text-zinc-400">
              Encode any 64-bit link ID on <code>ngpay_router</code> into a
              canonical Protocol 30 <code>W...</code> Muxed Contract StrKey, or
              decode any <code>W...</code> address back to <code>(C..., u64)</code>.
            </p>
            <div className="flex gap-2">
              <input
                value={muxedIdInput}
                onChange={(e) => setMuxedIdInput(e.target.value)}
                placeholder="Muxed u64 ID (e.g. 1001)"
                className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono outline-none"
              />
              <button
                type="button"
                onClick={handleEncode}
                className="px-4 py-2 rounded-xl bg-amber-400 text-black font-bold text-xs cursor-pointer"
              >
                Encode W...
              </button>
            </div>
            {encodedW && (
              <div className="bg-black/40 border border-amber-400/25 rounded-xl p-3 space-y-2 text-xs">
                {encodedW.qrDataUrl && (
                  <img
                    src={encodedW.qrDataUrl}
                    alt="W... Muxed Contract QR"
                    className="w-32 h-32 mx-auto rounded-lg bg-white p-1"
                  />
                )}
                <div className="font-mono break-all text-amber-300 text-[11px]">
                  {encodedW.wAddress}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-white/[0.06] space-y-2">
              <div className="flex gap-2">
                <input
                  value={decodeInput}
                  onChange={(e) => setDecodeInput(e.target.value)}
                  placeholder="Paste any W... address to decode"
                  className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono outline-none"
                />
                <button
                  type="button"
                  onClick={handleDecode}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold cursor-pointer"
                >
                  Decode
                </button>
              </div>
              {decodedResult && (
                <div className="bg-black/40 rounded-xl p-3 text-[11px] font-mono space-y-1">
                  <div className="text-zinc-400">
                    Contract: <span className="text-emerald-300">{decodedResult.contractId}</span>
                  </div>
                  <div className="text-zinc-400">
                    Muxed ID: <span className="text-amber-300">#{decodedResult.muxedId}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* On-chain links list */}
          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-400" />
              Recent On-Chain <code>W...</code> Payment Links
            </h3>
            {links.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Run the live Testnet split on the left to register your first
                CAP-84 muxed payment link.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {links.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-xl bg-black/40 border border-white/10 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">
                        #{l.id} · {l.title}
                      </span>
                      <span className="font-mono text-emerald-400">
                        {fromStroops(l.funded_amount).toFixed(1)} XLM
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-amber-300/90 truncate">
                      {l.muxedAddress}
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono">
                      Split: {l.split_wallet_bps / 100}% Wallet ·{" "}
                      {l.split_yield_bps / 100}% Yield ·{" "}
                      {l.split_spend_bps / 100}% Spend ({l.contributions} deposits)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
