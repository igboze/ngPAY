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
  Play,
  Wallet,
  AlertCircle,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { SplitBar } from "@/components/SplitBar";
import { formatNgn, formatUsd, fromStroops, shortenStellar, xlmFiatEquivalent } from "@/lib/format";
import { STELLAR_CONFIG } from "@/lib/stellar-config";
import { humanizeError } from "@/lib/human-error";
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
  const [ngnPerUsd, setNgnPerUsd] = useState(1400);
  const [xlmUsd, setXlmUsd] = useState(0.11);
  const [amountXlm, setAmountXlm] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [receipt, setReceipt] = useState<{
    hash: string;
    explorerUrl: string;
    split?: { to_wallet?: string; to_yield?: string; to_spend?: string };
  } | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [linkRes, oracleRes] = await Promise.all([
        fetch(`/api/router?linkId=${encodeURIComponent(id)}`),
        fetch("/api/oracles"),
      ]);
      const linkJson = await linkRes.json().catch(() => null);
      if (!linkRes.ok || !linkJson?.link) {
        // Invoice-specific not-found state (not the generic 404).
        setNotFound(true);
        setData(null);
      } else {
        setNotFound(false);
        setData(linkJson);
      }
      if (oracleRes.ok) {
        const o = await oracleRes.json();
        if (o?.fx?.ngnPerUsd) setNgnPerUsd(o.fx.ngnPerUsd);
        if (o?.crypto?.xlmUsd) setXlmUsd(o.crypto.xlmUsd);
      }
    } catch {
      setNotFound(true);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const payWithConnectedWallet = async () => {
    if (!confirming) { setConfirming(true); return; }
    setConfirming(false);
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
      setError(humanizeError(err));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const payWithTestnetPayer = async () => {
    if (!confirming) { setConfirming(true); return; }
    setConfirming(false);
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
        setError(humanizeError(json?.error));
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
    <div className="max-w-2xl mx-auto space-y-6">
      <Link
        href="/links"
        className="inline-flex items-center gap-1.5 text-xs text-[#9FB3AA] hover:text-[#34D399]"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Orbit Links
      </Link>

      {error && (
        <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 px-4 py-3 text-xs text-[#F87171] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data && (
        <div className="orbit-card rounded-3xl p-6 sm:p-8 space-y-4 animate-pulse" aria-label="Loading payment link">
          <div className="h-8 w-2/3 rounded-xl bg-white/[0.06]" />
          <div className="h-5 w-1/2 rounded-lg bg-white/[0.04]" />
          <div className="h-24 rounded-2xl bg-white/[0.05]" />
          <p className="text-xs font-mono text-[#9FB3AA]">Loading payment link from Stellar Testnet…</p>
        </div>
      )}

      {notFound && !loading && (
        <div className="orbit-card rounded-3xl p-6 sm:p-8 space-y-4 text-center">
          <AlertCircle className="w-10 h-10 text-[#F59E0B] mx-auto" />
          <h1 className="text-2xl font-extrabold text-[#F3F7F5]">This payment link doesn&apos;t exist</h1>
          <p className="text-sm text-[#9FB3AA] max-w-md mx-auto">
            We couldn&apos;t find Orbit Link #{id} on Stellar Testnet. Check the
            link for typos, or contact the person who sent it to you and ask
            them to resend it. No money has moved.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/" className="px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-extrabold text-sm transition">Go to ngPAY Orbit</Link>
            <button type="button" onClick={loadData} className="px-5 py-3 rounded-xl bg-[#0B1210] border border-white/[0.12] text-[#F3F7F5] font-semibold text-sm cursor-pointer">Try again</button>
          </div>
        </div>
      )}

      {data && link && (
        <div className="orbit-card rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <BrandMark className="w-10 h-10 shrink-0 mt-0.5" />
              <div>
                <div className="mono-label text-[#34D399]">
                  Orbit Link #{link.id} · Stellar Testnet
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-[#F3F7F5] mt-0.5">
                  {link.title}
                </h1>
                <div className="text-xs text-[#9FB3AA] font-mono mt-1">
                  Recipient {shortenStellar(link.owner, 6)} · {link.contributions}{" "}
                  payment{link.contributions === 1 ? "" : "s"}
                </div>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full font-mono text-[11px] font-bold ${
                link.active
                  ? "bg-[#10B981]/15 text-[#34D399]"
                  : "bg-[#F87171]/15 text-[#F87171]"
              }`}
            >
              {link.active ? "ACTIVE" : "PAUSED"}
            </span>
          </div>

          {STELLAR_CONFIG.network === "testnet" && (
            <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 px-4 py-3 text-sm text-[#F3F7F5]">
              <strong className="text-[#F59E0B]">Testnet demo — no real funds move.</strong>{" "}
              This checkout uses Stellar Testnet test money so you can try the
              flow safely. Do not send real funds to this link.
            </div>
          )}

          <div className="rounded-2xl bg-[#050908]/80 border border-white/[0.08] p-4 text-xs space-y-1.5">
            <div className="mono-label text-[#9FB3AA]">You are paying</div>
            <div className="text-sm font-bold text-[#F3F7F5]">{link.title}</div>
            <div className="text-[#9FB3AA]">
              Recipient wallet{" "}
              <span className="font-mono text-[#F3F7F5]">{shortenStellar(link.owner, 6)}</span>{" "}
              · Orbit Link #{link.id} · {link.contributions} payment{link.contributions === 1 ? "" : "s"} so far.
              Always confirm this matches the person who sent you the link.
            </div>
          </div>

          {/* Goal Progress */}
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-[#34D399] font-bold">
                {fundedXlm.toFixed(1)} XLM received ({xlmFiatEquivalent(fundedXlm, xlmUsd, ngnPerUsd)})
              </span>
              <span className="text-[#9FB3AA]">
                Goal {targetXlm.toFixed(1)} XLM ({xlmFiatEquivalent(targetXlm, xlmUsd, ngnPerUsd)}) · {pct.toFixed(0)}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#050908] overflow-hidden border border-white/[0.08]">
              <div
                className="h-full bg-[#10B981] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {/* Signature Split Bar showing exact routing */}
          <div className="rounded-2xl bg-[#050908]/80 border border-white/[0.08] p-4 space-y-3">
            <div className="mono-label text-[#9FB3AA]">
              Automatic Payment Routing
            </div>
            <SplitBar
              walletPct={link.split_wallet_bps / 100}
              yieldPct={link.split_yield_bps / 100}
              spendPct={link.split_spend_bps / 100}
            />
          </div>

          {/* QR + Payment Address */}
          <div className="grid sm:grid-cols-12 gap-5 items-center rounded-2xl bg-[#050908]/75 border border-white/[0.08] p-4">
            <div className="sm:col-span-4 flex justify-center">
              <img
                src={data.qrDataUrl}
                alt="Orbit Link Payment QR"
                className="w-36 h-36 rounded-xl bg-white p-1.5"
              />
            </div>
            <div className="sm:col-span-8 space-y-2.5 text-xs">
              <div className="mono-label text-[#9FB3AA]">
                Scan or copy Stellar W... payment address
              </div>
              <div className="flex items-center gap-2 bg-[#0B1210] border border-white/[0.1] rounded-xl p-2.5 font-mono">
                <span className="break-all text-[#F59E0B] text-[11px]">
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
                  className="text-[#34D399] shrink-0 cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-[#9FB3AA]">
                Paid once, split three ways, instantly on Stellar Testnet.
              </p>
            </div>
          </div>

          {/* Pay Controls */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <label className="block text-xs text-[#9FB3AA] mb-1">
                  Amount to send (USD · Testnet demo)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={Number((amountXlm * xlmUsd).toFixed(2))}
                  onChange={(e) => {
                    const usd = Number(e.target.value);
                    setAmountXlm(xlmUsd > 0 ? Math.max(0, usd / xlmUsd) : 0);
                    setConfirming(false);
                  }}
                  className="w-44 px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-base font-bold text-[#F3F7F5]"
                />
                <div className="text-[11px] font-mono text-[#9FB3AA] mt-1">
                  = {amountXlm.toFixed(2)} XLM · {formatNgn(ngnValue)}
                </div>
              </div>
              <div className="text-xs font-mono text-[#9FB3AA]">
                Rate-checked estimate:{" "}
                <strong className="text-[#F3F7F5]">
                  {formatUsd(usdValue)}
                </strong>{" "}
                ·{" "}
                <strong className="text-[#F59E0B]">
                  {formatNgn(ngnValue)}
                </strong>
              </div>
            </div>

            <div className="rounded-xl bg-[#050908]/80 border border-white/[0.08] px-4 py-3 text-xs text-[#9FB3AA] space-y-1 font-mono">
              <div className="flex justify-between"><span>Amount</span><span className="text-[#F3F7F5]">{formatUsd(usdValue)} · {formatNgn(ngnValue)} · {amountXlm.toFixed(2)} XLM</span></div>
              <div className="flex justify-between"><span>ngPAY Orbit fee (Testnet demo)</span><span className="text-[#34D399]">$0.00</span></div>
              <div className="flex justify-between"><span>Stellar network fee</span><span>paid by sender, &lt; $0.01 in XLM</span></div>
              <div className="flex justify-between font-bold"><span>Total you send</span><span className="text-[#F3F7F5]">{formatUsd(usdValue)} ({amountXlm.toFixed(2)} XLM)</span></div>
              <div className="text-[11px]">Rate: 1 XLM ≈ {formatUsd(xlmUsd, 4)} · $1 ≈ {formatNgn(ngnPerUsd)} — estimate only, checked again when you confirm. Splits {link.split_wallet_bps / 100}% wallet · {link.split_yield_bps / 100}% savings · {link.split_spend_bps / 100}% spend.</div>
            </div>
            {confirming && (
              <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 px-4 py-3 text-sm text-[#F3F7F5]">
                Confirm: send <strong>{formatUsd(usdValue)} ({formatNgn(ngnValue)} · {amountXlm.toFixed(2)} XLM Testnet)</strong> to
                Orbit Link #{link.id} “{link.title}” (recipient {shortenStellar(link.owner, 6)})?
                Fee $0.00. Tap the pay button again to confirm, or change the amount to cancel.
              </div>
            )}
            {!canSign && (
              <div className="text-xs text-[#9FB3AA] space-y-2">
                <p>To pay you need a Stellar wallet — connecting takes about 30 seconds. No wallet yet? Start the free Testnet wallet below; it uses test money only.</p>
                <button type="button" onClick={() => setShowGuide((v) => !v)} className="text-[#34D399] font-semibold hover:underline cursor-pointer">
                  I don&apos;t have a Stellar wallet — how does this work?
                </button>
                {showGuide && (
                  <ol className="list-decimal ml-5 space-y-1 text-[#9FB3AA]">
                    <li>Tap “Start free Testnet wallet” — we create a test wallet in your browser, no sign-up.</li>
                    <li>It is topped up with free Testnet XLM (test money, no real value).</li>
                    <li>Check the amount above, tap Pay, then tap again to confirm.</li>
                    <li>You get a receipt you can verify on the Stellar ledger. For real payments later, connect your own wallet (Freighter, xBull, Albedo, Lobstr) — never share your seed phrase with anyone.</li>
                  </ol>
                )}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              {canSign ? (
                <button
                  disabled={busy}
                  onClick={payWithConnectedWallet}
                  className="py-3 px-4 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <Wallet className="w-4 h-4" />
                  {busy
                    ? "Settling on Stellar..."
                    : confirming
                      ? `Confirm — pay ${formatUsd(usdValue)} (${amountXlm.toFixed(2)} XLM)`
                      : `Pay ${formatUsd(usdValue)} (${amountXlm.toFixed(2)} XLM)`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={createDemoWallet}
                  className="py-3 px-4 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <Wallet className="w-4 h-4" />
                  Start free Testnet wallet to pay
                </button>
              )}

              <button
                disabled={busy}
                onClick={payWithTestnetPayer}
                className="py-3 px-4 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] disabled:opacity-45 text-[#F3F7F5] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Play className="w-4 h-4 text-[#F59E0B]" />
                {busy
                  ? "Routing Testnet Payment..."
                  : confirming
                    ? `Confirm test payment ${formatUsd(usdValue)}`
                    : `Try instant test payment (${formatUsd(usdValue)})`}
              </button>
            </div>
          </div>

          {receipt && (
            <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-bold text-[#34D399]">
                <CheckCircle2 className="w-4 h-4" />
                Payment Settled &amp; Split — Don&apos;t trust the screenshot. Check the
                ledger.
              </div>
              {receipt.split && (
                <SplitBar
                  compact
                  walletPct={link.split_wallet_bps / 100}
                  yieldPct={link.split_yield_bps / 100}
                  spendPct={link.split_spend_bps / 100}
                  amounts={{
                    wallet: `${fromStroops(receipt.split.to_wallet || "0").toFixed(1)} XLM`,
                    yield: `${fromStroops(receipt.split.to_yield || "0").toFixed(1)} XLM`,
                    spend: `${fromStroops(receipt.split.to_spend || "0").toFixed(1)} XLM`,
                  }}
                />
              )}
              <a
                href={receipt.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline font-mono text-[11px]"
              >
                Verify receipt {shortenStellar(receipt.hash, 6)} on Stellar Testnet
                <ExternalLink className="w-3 h-3" />
              </a>
              <div className="flex gap-3">
                <button type="button" onClick={() => window.print()} className="text-[#34D399] font-semibold hover:underline cursor-pointer">Print / save receipt</button>
                <button type="button" onClick={() => navigator.clipboard.writeText(receipt.explorerUrl)} className="text-[#34D399] font-semibold hover:underline cursor-pointer">Copy receipt link</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
