"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Sparkles,
  Wallet,
  AlertCircle,
} from "lucide-react";
import { formatNgn, formatUsd, fromStroops, shortenStellar } from "@/lib/format";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";

interface LinkCheckoutData {
  routerContractId: string;
  muxedAddress: string;
  sep0007Uri: string;
  qrDataUrl: string;
  link: {
    id: string;
    owner: string;
    title: string;
    target_amount: string;
    funded_amount: string;
    contributions: number;
    split_wallet_bps: number;
    split_yield_bps: number;
    split_spend_bps: number;
    yield_vault: string;
    spend_sink: string;
    active: boolean;
  };
}

export default function PayLinkCheckoutPage() {
  const params = useParams();
  const id = String(params?.id || "1001");
  const { publicKey, canSign, createDemoWallet, executeContractCall } =
    useStellarWallet();
  const { haptic } = useTelegram();

  const [data, setData] = useState<LinkCheckoutData | null>(null);
  const [ngnPerUsd, setNgnPerUsd] = useState(1450);
  const [xlmUsd, setXlmUsd] = useState(0.11);
  const [amountXlm, setAmountXlm] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [receipt, setReceipt] = useState<{
    hash: string;
    explorerUrl: string;
    split?: { to_wallet?: string; to_yield?: string; to_spend?: string };
  } | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    const [linkRes, oracleRes] = await Promise.all([
      fetch(`/api/router?linkId=${encodeURIComponent(id)}`),
      fetch("/api/oracles"),
    ]);
    const linkJson = await linkRes.json();
    if (!linkRes.ok) {
      setError(linkJson?.error || `Link #${id} not found on ngpay_router`);
    } else {
      setData(linkJson);
    }
    if (oracleRes.ok) {
      const o = await oracleRes.json();
      if (o?.fx?.ngnPerUsd) setNgnPerUsd(o.fx.ngnPerUsd);
      if (o?.crypto?.xlmUsd) setXlmUsd(o.crypto.xlmUsd);
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const payWithConnectedWallet = async () => {
    setError(null);
    setReceipt(null);
    setBusy(true);
    try {
      const res = await executeContractCall({
        operation: "router_deposit_muxed",
        linkId: id,
        amountXlm: Number(amountXlm),
      });
      setReceipt({
        hash: res.hash,
        explorerUrl: res.explorerUrl,
        split: res.returnValue as {
          to_wallet?: string;
          to_yield?: string;
          to_spend?: string;
        },
      });
      haptic("success");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed");
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const payWithDemoPayer = async () => {
    setError(null);
    setReceipt(null);
    setBusy(true);
    try {
      const res = await fetch("/api/router", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "demo_pay_link",
          linkId: id,
          amountXlm: Number(amountXlm),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error || "Testnet payment failed");
        haptic("error");
        return;
      }
      setReceipt({
        hash: json.tx.hash,
        explorerUrl: json.tx.explorerUrl,
        split: json.split,
      });
      haptic("success");
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const link = data?.link;
  const targetXlm = link ? fromStroops(link.target_amount) : 0;
  const fundedXlm = link ? fromStroops(link.funded_amount) : 0;
  const pct = targetXlm > 0 ? Math.min(100, (fundedXlm / targetXlm) * 100) : 0;
  const usdValue = amountXlm * xlmUsd;
  const ngnValue = usdValue * ngnPerUsd;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Link
        href="/links"
        className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-emerald-400"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to CAP-84 W... Links
      </Link>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {data && link && (
        <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-xs font-mono mb-2">
                <Link2 className="w-3.5 h-3.5" /> CAP-84 W... Checkout #{link.id}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold">{link.title}</h1>
              <div className="text-xs text-zinc-400 font-mono mt-1">
                Owner: {shortenStellar(link.owner, 6)} · {link.contributions} on-chain
                deposits
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                link.active
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-red-500/15 text-red-300"
              }`}
            >
              {link.active ? "ACTIVE" : "PAUSED"}
            </span>
          </div>

          {/* Progress bar */}
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-emerald-300 font-bold">
                {fundedXlm.toFixed(1)} XLM funded
              </span>
              <span className="text-zinc-400">
                Goal: {targetXlm.toFixed(1)} XLM ({pct.toFixed(0)}%)
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-black/50 overflow-hidden border border-white/10">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-amber-400"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {/* QR + CAP-84 Address */}
          <div className="grid sm:grid-cols-12 gap-5 items-center bg-black/35 rounded-2xl p-4 border border-white/[0.06]">
            <div className="sm:col-span-4 flex justify-center">
              <img
                src={data.qrDataUrl}
                alt="SEP-0007 W... Payment QR"
                className="w-40 h-40 rounded-xl bg-white p-1.5"
              />
            </div>
            <div className="sm:col-span-8 space-y-3 text-xs">
              <div>
                <div className="text-zinc-400 mb-1">
                  Protocol 30 CAP-84 Muxed Contract Address
                </div>
                <div className="flex items-center gap-2 bg-black/60 border border-amber-400/25 rounded-xl p-2.5 font-mono">
                  <span className="break-all text-amber-300 text-[11px]">
                    {data.muxedAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(data.muxedAddress);
                      setCopied(true);
                      haptic("light");
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="text-emerald-400 shrink-0 cursor-pointer"
                  >
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center font-mono">
                <div className="rounded-lg bg-black/40 p-2">
                  <div className="font-bold text-white">
                    {link.split_wallet_bps / 100}%
                  </div>
                  <div className="text-[10px] text-zinc-400">Owner Wallet</div>
                </div>
                <div className="rounded-lg bg-black/40 p-2">
                  <div className="font-bold text-emerald-400">
                    {link.split_yield_bps / 100}%
                  </div>
                  <div className="text-[10px] text-zinc-400">Yield Vault</div>
                </div>
                <div className="rounded-lg bg-black/40 p-2">
                  <div className="font-bold text-amber-300">
                    {link.split_spend_bps / 100}%
                  </div>
                  <div className="text-[10px] text-zinc-400">Spend Sink</div>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Box */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Payment Amount (XLM SAC)
                </label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={amountXlm}
                  onChange={(e) => setAmountXlm(Number(e.target.value))}
                  className="w-44 px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 font-mono text-base font-bold"
                />
              </div>
              <div className="text-xs font-mono text-zinc-300">
                Live Guarded Value:{" "}
                <strong className="text-emerald-300">{formatUsd(usdValue)}</strong>{" "}
                · <strong className="text-amber-300">{formatNgn(ngnValue)}</strong>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              {canSign ? (
                <button
                  disabled={busy}
                  onClick={payWithConnectedWallet}
                  className="py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  {busy
                    ? "Signing deposit_muxed..."
                    : `Pay ${amountXlm} XLM (${shortenStellar(publicKey || "", 4)})`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={createDemoWallet}
                  className="py-3 px-4 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  Connect 1-Click Testnet Signer
                </button>
              )}

              <button
                disabled={busy}
                onClick={payWithDemoPayer}
                className="py-3 px-4 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 disabled:opacity-50 text-amber-200 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {busy ? "Routing on Testnet..." : `1-Click Friendbot Pay ${amountXlm} XLM`}
              </button>
            </div>
          </div>

          {receipt && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-4 space-y-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                Atomic CAP-84 Split Confirmed On-Chain!
              </div>
              {receipt.split && (
                <div className="font-mono text-zinc-200">
                  Routed:{" "}
                  {fromStroops(receipt.split.to_wallet || "0").toFixed(2)} XLM Wallet ·{" "}
                  {fromStroops(receipt.split.to_yield || "0").toFixed(2)} XLM Yield ·{" "}
                  {fromStroops(receipt.split.to_spend || "0").toFixed(2)} XLM Spend
                </div>
              )}
              <a
                href={receipt.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sky-400 hover:underline font-mono"
              >
                View Tx {shortenStellar(receipt.hash, 6)} on Stellar Expert
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
