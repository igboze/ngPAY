"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Globe,
  Sparkles,
  Wallet,
  CreditCard,
  Users,
  FileText,
  FlaskConical,
} from "lucide-react";
import { formatNgn, formatUsd } from "@/lib/format";

interface PublicLinkData {
  id: string;
  slug: string;
  mode: "pay_for_me" | "invoice" | "group_pool";
  title: string;
  description?: string | null;
  targetUsd: number;
  fundedUsd: number;
  contributions: number;
  cardType?: string | null;
  vibedPaymentId?: string | null;
  payAddress?: string | null;
  payAmount: number;
  checkoutUrl?: string | null;
  solanaPayUrl?: string | null;
  splitWalletPct: number;
  splitCardPct: number;
  splitNgnPct: number;
  status: string;
  creatorHandle: string;
  creatorTier: string;
  qrDataUrl?: string | null;
  blinkUrl: string;
}

interface OriginToken {
  assetId: string;
  blockchain: string;
  chainLabel: string;
  symbol: string;
}

export default function PublicPaymentLinkPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug;

  const [link, setLink] = useState<PublicLinkData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ngnRate, setNgnRate] = useState(1580);
  const [payTab, setPayTab] = useState<"solana" | "anychain">("solana");
  const [copied, setCopied] = useState<string | null>(null);

  // NEAR Intents bridge state for cross-chain sponsor payment
  const [origins, setOrigins] = useState<OriginToken[]>([]);
  const [selectedOrigin, setSelectedOrigin] = useState("");
  const [refundAddr, setRefundAddr] = useState("");
  const [bridgeQuote, setBridgeQuote] = useState<{
    depositAddress?: string;
    amountInFormatted: string;
    qrDataUrl?: string | null;
    originSymbol: string;
    originChain: string;
  } | null>(null);
  const [bridgeBusy, setBridgeBusy] = useState(false);

  const fetchLink = () => {
    if (!slug) return;
    fetch(`/api/links/${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.link) setLink(d.link);
        else setError(d?.error?.message || "ngPAY link not found.");
      })
      .catch(() => setError("Failed to load payment link."))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchLink();
    fetch("/api/pricing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ngn?.onRampRate) setNgnRate(d.ngn.onRampRate);
      })
      .catch(() => {});
    fetch("/api/bridge/tokens")
      .then((r) => r.json())
      .then((d) => {
        if (d?.origins?.length) {
          setOrigins(d.origins);
          setSelectedOrigin(d.origins[0].assetId);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const copy = (k: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(k);
    setTimeout(() => setCopied(null), 1500);
  };

  const handleBridgePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link) return;
    const tok = origins.find((o) => o.assetId === selectedOrigin);
    if (!tok) return;
    setBridgeBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bridge/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originAsset: tok.assetId,
          originChain: tok.blockchain,
          originSymbol: tok.symbol,
          refundAddress: refundAddr.trim(),
          targetMode: "payment_link",
          paymentLinkId: link.id,
          amountUsd: link.payAmount,
          dry: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Could not create cross-chain deposit address.");
        return;
      }
      setBridgeQuote({
        depositAddress: data.quote?.depositAddress,
        amountInFormatted: data.quote?.amountInFormatted,
        qrDataUrl: data.qrDataUrl,
        originSymbol: tok.symbol,
        originChain: tok.chainLabel,
      });
    } finally {
      setBridgeBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-xl mx-auto my-16 glass-panel rounded-3xl p-8 text-center text-sm text-zinc-400">
        Loading ngPAY link…
      </div>
    );
  }

  if (!link) {
    return (
      <div className="max-w-xl mx-auto my-16 glass-panel rounded-3xl p-8 text-center space-y-4">
        <div className="text-lg font-bold">{error || "Link not found"}</div>
        <Link
          href="/"
          className="inline-block px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold text-xs"
        >
          Back to ngPAY
        </Link>
      </div>
    );
  }

  const modeBadge =
    link.mode === "invoice"
      ? { label: "Freelancer Invoice", icon: FileText, color: "text-sky-300 bg-sky-500/15" }
      : link.mode === "group_pool"
        ? { label: "Shared Group Virtual Card", icon: Users, color: "text-amber-300 bg-amber-500/15" }
        : { label: "Pay-for-Me · Virtual Card Load", icon: CreditCard, color: "text-emerald-300 bg-emerald-500/15" };
  const ModeIcon = modeBadge.icon;
  const pct = Math.min(100, Math.round((link.fundedUsd / Math.max(link.targetUsd, 1)) * 100));

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${modeBadge.color}`}
            >
              <ModeIcon className="w-3.5 h-3.5" />
              {modeBadge.label}
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {link.title}
            </h1>
            <p className="text-xs text-zinc-400">
              Requested by <strong className="text-white">@{link.creatorHandle}</strong>
              {link.description ? ` · ${link.description}` : ""}
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-2xl font-extrabold font-mono text-emerald-400">
              {formatUsd(link.payAmount)}
            </div>
            <div className="text-xs font-mono text-zinc-400">
              ≈ {formatNgn(link.payAmount * ngnRate)}
            </div>
          </div>
        </div>

        {/* Progress / Split Info */}
        {link.mode === "group_pool" && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-zinc-400 font-mono">
              <span>Funded: {formatUsd(link.fundedUsd)}</span>
              <span>
                {pct}% of {formatUsd(link.targetUsd)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-emerald-400 rounded-full"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {link.mode === "invoice" && (
          <div className="grid grid-cols-3 gap-2 text-center text-xs bg-black/30 rounded-xl p-3 border border-white/[0.06]">
            <div>
              <div className="font-mono font-bold text-emerald-400">
                {link.splitCardPct}%
              </div>
              <div className="text-[11px] text-zinc-400">To Virtual Card</div>
            </div>
            <div>
              <div className="font-mono font-bold text-white">
                {link.splitWalletPct}%
              </div>
              <div className="text-[11px] text-zinc-400">To Solana Wallet</div>
            </div>
            <div>
              <div className="font-mono font-bold text-amber-300">
                {link.splitNgnPct}%
              </div>
              <div className="text-[11px] text-zinc-400">To ₦ Naira Bank</div>
            </div>
          </div>
        )}

        {link.status === "completed" ? (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-5 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
            <div className="font-bold text-emerald-200">
              Paid &amp; Settled on Solana!
            </div>
            <p className="text-xs text-zinc-300">
              Funds have landed and the recipient&apos;s ngPAY virtual card /
              account has been credited automatically.
            </p>
          </div>
        ) : (
          <>
            {/* Payment Rail Tabs */}
            <div className="grid grid-cols-2 gap-2 bg-black/40 p-1 rounded-xl border border-white/[0.06]">
              <button
                onClick={() => setPayTab("solana")}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  payTab === "solana"
                    ? "bg-emerald-500 text-black"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                <Wallet className="w-3.5 h-3.5" /> Pay with Solana USDC
              </button>
              <button
                onClick={() => setPayTab("anychain")}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  payTab === "anychain"
                    ? "bg-amber-400 text-black"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                <Globe className="w-3.5 h-3.5" /> Pay from Tron / BSC / Base / ETH
              </button>
            </div>

            {payTab === "solana" ? (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-5 bg-black/30 rounded-2xl p-4 border border-white/[0.06]">
                  {link.qrDataUrl && (
                    <img
                      src={link.qrDataUrl}
                      alt="Solana Pay USDC QR"
                      className="w-40 h-40 rounded-xl bg-white p-1.5 shrink-0"
                    />
                  )}
                  <div className="space-y-2.5 flex-1 min-w-0 text-xs">
                    <div className="font-semibold text-white">
                      Send exactly{" "}
                      <span className="font-mono text-emerald-400">
                        {link.payAmount} USDC (Solana)
                      </span>
                    </div>
                    {link.payAddress && (
                      <div className="flex items-center justify-between gap-2 bg-black/50 p-2.5 rounded-lg border border-white/10 font-mono">
                        <span className="truncate text-zinc-300">
                          {link.payAddress}
                        </span>
                        <button
                          onClick={() => copy("addr", link.payAddress!)}
                          className="text-emerald-400 shrink-0 cursor-pointer"
                        >
                          {copied === "addr" ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {link.checkoutUrl && (
                        <a
                          href={link.checkoutUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 text-black font-bold"
                        >
                          Pay on Vibed Checkout <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <a
                        href={link.blinkUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        Open Solana Blink
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleBridgePay} className="space-y-4">
                <p className="text-xs text-zinc-400">
                  Powered by <strong>NEAR Intents 1Click (EXACT_OUTPUT)</strong>.
                  Send USDT/USDC from Tron, BSC, Base, Arbitrum, ETH, TON, or
                  directly from Binance/Bybit — exact Solana USDC settles straight
                  into this ngPAY link.
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Pay From Chain &amp; Token
                    </label>
                    <select
                      value={selectedOrigin}
                      onChange={(e) => setSelectedOrigin(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
                    >
                      {origins.map((o) => (
                        <option key={o.assetId} value={o.assetId}>
                          {o.chainLabel} · {o.symbol}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Your Refund Address (on origin chain)
                    </label>
                    <input
                      value={refundAddr}
                      onChange={(e) => setRefundAddr(e.target.value)}
                      required
                      placeholder="0x... or T... refund address"
                      className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs font-mono outline-none"
                    />
                  </div>
                </div>
                {error && <div className="text-xs text-red-400">{error}</div>}
                <button
                  disabled={bridgeBusy}
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs cursor-pointer"
                >
                  {bridgeBusy
                    ? "Getting EXACT_OUTPUT Deposit Address..."
                    : `Generate Any-Chain Deposit Address (${formatUsd(link.payAmount)} USDC Out)`}
                </button>

                {bridgeQuote?.depositAddress && (
                  <div className="bg-black/40 border border-amber-400/30 rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-4">
                    {bridgeQuote.qrDataUrl && (
                      <img
                        src={bridgeQuote.qrDataUrl}
                        alt="NEAR Intents Deposit QR"
                        className="w-36 h-36 rounded-xl bg-white p-1.5"
                      />
                    )}
                    <div className="space-y-2 text-xs flex-1 min-w-0">
                      <div className="font-bold text-amber-300">
                        Send {bridgeQuote.amountInFormatted} {bridgeQuote.originSymbol} on{" "}
                        {bridgeQuote.originChain}
                      </div>
                      <div className="font-mono bg-black/60 p-2 rounded-lg flex items-center justify-between gap-2">
                        <span className="truncate">{bridgeQuote.depositAddress}</span>
                        <button
                          type="button"
                          onClick={() => copy("near", bridgeQuote.depositAddress!)}
                          className="text-amber-300 shrink-0 cursor-pointer"
                        >
                          {copied === "near" ? "Copied ✓" : "Copy"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </form>
            )}

            {/* Quick Sandbox Pay Button for Judges */}
            {link.vibedPaymentId && (
              <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
                  Testing in Vibed Sandbox?
                </span>
                <button
                  onClick={async () => {
                    await fetch("/api/sandbox", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "pay_payment",
                        paymentId: link.vibedPaymentId,
                      }),
                    });
                    fetchLink();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold cursor-pointer"
                >
                  Simulate Payment Paid
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
