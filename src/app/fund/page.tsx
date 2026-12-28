"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Globe,
  Link2,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  ArrowDownToLine,
  ArrowUpFromLine,
  Building2,
  Sparkles,
  FlaskConical,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { useNgpayAuth } from "@/components/Providers";
import { formatNgn, formatUsd } from "@/lib/format";

interface OriginToken {
  assetId: string;
  blockchain: string;
  chainLabel: string;
  symbol: string;
  price?: number;
}

interface CardSummary {
  id: string;
  vibedCardId: string;
  label: string;
  type: "online" | "standard";
  last4?: string | null;
}

interface PaymentLinkItem {
  id: string;
  slug: string;
  mode: string;
  title: string;
  targetUsd: number;
  fundedUsd: number;
  status: string;
  shareUrl: string;
  blinkUrl: string;
}

interface PajBank {
  id: string;
  code: string;
  name: string;
}

interface PajOrderItem {
  id: string;
  direction: string;
  purpose: string;
  ngnAmount: number;
  usdcAmount: number;
  rate: number;
  depositAccount?: string | null;
  depositBank?: string | null;
  depositName?: string | null;
  solDepositAddr?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  accountName?: string | null;
  status: string;
  createdAt: string;
}

function FundPageInner() {
  const searchParams = useSearchParams();
  const initialTab =
    (searchParams.get("tab") as "bridge" | "naira" | "links") || "bridge";

  const { authenticated, login, solanaAddress, apiFetch } = useNgpayAuth();
  const [tab, setTab] = useState<"bridge" | "naira" | "links">(initialTab);
  const [ngnOnRate, setNgnOnRate] = useState(1580);
  const [ngnOffRate, setNgnOffRate] = useState(1555);
  const [livemode, setLivemode] = useState(false);
  const [cards, setCards] = useState<CardSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // NEAR Intents Bridge state
  const [origins, setOrigins] = useState<OriginToken[]>([]);
  const [originAsset, setOriginAsset] = useState("");
  const [bridgeTarget, setBridgeTarget] = useState<"card_topup" | "new_card" | "wallet">("card_topup");
  const [bridgeCardId, setBridgeCardId] = useState("");
  const [bridgeAmountUsd, setBridgeAmountUsd] = useState(25);
  const [refundAddress, setRefundAddress] = useState("");
  const [bridgeLoading, setBridgeLoading] = useState(false);
  const [bridgeResult, setBridgeResult] = useState<{
    depositAddress?: string;
    amountInFormatted?: string;
    amountOutFormatted?: string;
    qrDataUrl?: string | null;
    originSymbol?: string;
    chainLabel?: string;
    intentId?: string;
    status?: string;
  } | null>(null);

  // PAJ Cash NGN Ramp state
  const [hasPajSession, setHasPajSession] = useState(false);
  const [pajIdentifier, setPajIdentifier] = useState("");
  const [pajOtpSent, setPajOtpSent] = useState(false);
  const [pajOtp, setPajOtp] = useState("");
  const [pajMode, setPajMode] = useState<"onramp" | "offramp">("onramp");
  const [pajNgnAmount, setPajNgnAmount] = useState(30000);
  const [pajUsdcAmount, setPajUsdcAmount] = useState(25);
  const [pajBanks, setPajBanks] = useState<PajBank[]>([]);
  const [selectedBankId, setSelectedBankId] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [resolvedAccountName, setResolvedAccountName] = useState<string | null>(null);
  const [pajOrders, setPajOrders] = useState<PajOrderItem[]>([]);
  const [pajBusy, setPajBusy] = useState(false);

  // Shareable ngPAY Links state
  const [links, setLinks] = useState<PaymentLinkItem[]>([]);
  const [linkMode, setLinkMode] = useState<"pay_for_me" | "invoice" | "group_pool">("pay_for_me");
  const [linkTitle, setLinkTitle] = useState("AWS & ChatGPT Virtual Card Top-Up");
  const [linkDesc, setLinkDesc] = useState("Fund my ngPAY virtual card directly via Solana USDC or any chain.");
  const [linkUsd, setLinkUsd] = useState(50);
  const [linkSlug, setLinkSlug] = useState("");
  const [linkCardId, setLinkCardId] = useState("");
  const [splitCardPct, setSplitCardPct] = useState(50);
  const [splitWalletPct, setSplitWalletPct] = useState(30);
  const [splitNgnPct, setSplitNgnPct] = useState(20);

  const loadData = useCallback(async () => {
    fetch("/api/pricing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ngn?.onRampRate) setNgnOnRate(d.ngn.onRampRate);
        if (d?.ngn?.offRampRate) setNgnOffRate(d.ngn.offRampRate);
        if (d?.mode) setLivemode(Boolean(d.mode.livemode));
      })
      .catch(() => {});

    fetch("/api/bridge/tokens")
      .then((r) => r.json())
      .then((d) => {
        if (d?.origins?.length) {
          setOrigins(d.origins);
          setOriginAsset((prev) => prev || d.origins[0].assetId);
        }
      })
      .catch(() => {});

    if (!authenticated) return;

    const [meRes, cardsRes, linksRes, pajOrdersRes] = await Promise.all([
      apiFetch("/api/me").catch(() => null),
      apiFetch("/api/cards").catch(() => null),
      apiFetch("/api/links").catch(() => null),
      apiFetch("/api/paj/orders").catch(() => null),
    ]);

    if (meRes?.ok) {
      const me = await meRes.json();
      setHasPajSession(Boolean(me?.user?.hasPajSession));
      if (me?.user?.email && !pajIdentifier) setPajIdentifier(me.user.email);
    }
    if (cardsRes?.ok) {
      const c = await cardsRes.json();
      const list = c.cards || [];
      setCards(list);
      if (list.length > 0) {
        setBridgeCardId((prev) => prev || list[0].vibedCardId);
        setLinkCardId((prev) => prev || list[0].vibedCardId);
      } else {
        setBridgeTarget("wallet");
      }
    }
    if (linksRes?.ok) {
      const l = await linksRes.json();
      setLinks(l.links || []);
    }
    if (pajOrdersRes?.ok) {
      const po = await pajOrdersRes.json();
      setPajOrders(po.orders || []);
      if (po.rates?.onRampRate) setNgnOnRate(po.rates.onRampRate);
      if (po.rates?.offRampRate) setNgnOffRate(po.rates.offRampRate);
    }
  }, [authenticated, apiFetch, pajIdentifier]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (tab === "naira" && authenticated && pajBanks.length === 0) {
      apiFetch("/api/paj/banks")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.banks?.length) {
            setPajBanks(d.banks);
            setSelectedBankId(d.banks[0].id);
          }
        })
        .catch(() => {});
    }
  }, [tab, authenticated, apiFetch, pajBanks.length]);

  const copy = (k: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(k);
    setTimeout(() => setCopied(null), 1500);
  };

  // --- NEAR Intents Quote ---
  const handleBridgeQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const tok = origins.find((o) => o.assetId === originAsset);
    if (!tok) return;
    setBridgeLoading(true);
    try {
      const res = await apiFetch("/api/bridge/quote", {
        method: "POST",
        body: JSON.stringify({
          originAsset: tok.assetId,
          originChain: tok.blockchain,
          originSymbol: tok.symbol,
          refundAddress: refundAddress.trim(),
          targetMode: bridgeTarget,
          amountUsd: Number(bridgeAmountUsd),
          cardId: bridgeTarget === "card_topup" ? bridgeCardId : undefined,
          cardType: "online",
          destinationAddress: solanaAddress || undefined,
          dry: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Bridge quote failed.");
        return;
      }
      setBridgeResult({
        depositAddress: data.quote?.depositAddress,
        amountInFormatted: data.quote?.amountInFormatted,
        amountOutFormatted: data.quote?.amountOutFormatted,
        qrDataUrl: data.qrDataUrl,
        originSymbol: tok.symbol,
        chainLabel: tok.chainLabel,
        intentId: data.intent?.id,
        status: data.intent?.status || "PENDING_DEPOSIT",
      });
      setNotice("EXACT_OUTPUT deposit address generated via NEAR Intents 1Click!");
    } finally {
      setBridgeLoading(false);
    }
  };

  const checkBridgeStatus = async () => {
    if (!bridgeResult?.depositAddress) return;
    const res = await apiFetch(
      `/api/bridge/quote?depositAddress=${encodeURIComponent(bridgeResult.depositAddress)}`
    );
    const data = await res.json();
    if (res.ok && data.status?.status) {
      setBridgeResult((prev) =>
        prev ? { ...prev, status: data.status.status } : prev
      );
    }
  };

  // --- PAJ Cash Handlers ---
  const handlePajInitiate = async () => {
    setError(null);
    setNotice(null);
    setPajBusy(true);
    try {
      const res = await apiFetch("/api/paj/auth", {
        method: "POST",
        body: JSON.stringify({ action: "initiate", identifier: pajIdentifier.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Could not send PAJ OTP.");
        return;
      }
      setPajOtpSent(true);
      setNotice(data.message || "PAJ verification OTP sent! Enter the code below.");
    } finally {
      setPajBusy(false);
    }
  };

  const handlePajVerify = async () => {
    setError(null);
    setNotice(null);
    setPajBusy(true);
    try {
      const res = await apiFetch("/api/paj/auth", {
        method: "POST",
        body: JSON.stringify({
          action: "verify",
          identifier: pajIdentifier.trim(),
          otp: pajOtp.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Invalid PAJ OTP.");
        return;
      }
      setHasPajSession(true);
      setPajOtpSent(false);
      setNotice("PAJ Cash Production session verified! You can now deposit & cash out Naira (₦).");
      loadData();
    } finally {
      setPajBusy(false);
    }
  };

  const handleResolveBank = async () => {
    if (!selectedBankId || accountNumber.length < 10) return;
    setError(null);
    setPajBusy(true);
    try {
      const res = await apiFetch("/api/paj/banks", {
        method: "POST",
        body: JSON.stringify({
          bankId: selectedBankId,
          accountNumber: accountNumber.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Could not verify Nigerian bank account.");
        return;
      }
      setResolvedAccountName(data.accountName);
      setNotice(`Verified NUBAN: ${data.accountName}`);
    } finally {
      setPajBusy(false);
    }
  };

  const handlePajOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setPajBusy(true);
    try {
      const bankObj = pajBanks.find((b) => b.id === selectedBankId);
      const res = await apiFetch("/api/paj/orders", {
        method: "POST",
        body: JSON.stringify(
          pajMode === "onramp"
            ? {
                direction: "onramp",
                purpose: "card_topup",
                ngnAmount: Number(pajNgnAmount),
                targetCardId: bridgeCardId || undefined,
              }
            : {
                direction: "offramp",
                purpose: "wallet",
                usdcAmount: Number(pajUsdcAmount),
                bankId: selectedBankId,
                bankCode: bankObj?.code,
                bankName: bankObj?.name,
                accountNumber: accountNumber.trim(),
                accountName: resolvedAccountName || undefined,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Could not create PAJ order.");
        return;
      }
      setNotice(
        pajMode === "onramp"
          ? "PAJ Naira deposit account generated! Transfer ₦ via bank app to receive Solana USDC."
          : "PAJ Naira payout order created! Send USDC to the Solana deposit address for instant NIBSS NIP credit."
      );
      await loadData();
    } finally {
      setPajBusy(false);
    }
  };

  // --- Create ngPAY Link ---
  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await apiFetch("/api/links", {
      method: "POST",
      body: JSON.stringify({
        mode: linkMode,
        title: linkTitle,
        description: linkDesc,
        targetUsd: Number(linkUsd),
        customSlug: linkSlug.trim() || undefined,
        cardId: linkCardId || undefined,
        cardType: "online",
        splitCardPct: linkMode === "invoice" ? splitCardPct : 100,
        splitWalletPct: linkMode === "invoice" ? splitWalletPct : 0,
        splitNgnPct: linkMode === "invoice" ? splitNgnPct : 0,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message || "Could not create ngPAY link.");
      return;
    }
    setNotice("Shareable ngPAY Link & Solana Blink created!");
    setLinkSlug("");
    await loadData();
  };

  if (!authenticated) {
    return (
      <div className="glass-panel rounded-3xl p-10 text-center space-y-4 max-w-lg mx-auto my-12">
        <Globe className="w-10 h-10 text-emerald-400 mx-auto" />
        <h1 className="text-2xl font-bold">Sign in to Fund, Bridge &amp; Create Links</h1>
        <p className="text-sm text-zinc-400">
          Bridge from Tron/BSC/Base/ETH via NEAR Intents, ramp Naira (₦) via PAJ
          Cash, or create Pay-for-Me &amp; Freelancer Invoice links.
        </p>
        <button
          onClick={login}
          className="px-6 py-3 rounded-xl bg-emerald-500 text-black font-bold text-sm cursor-pointer"
        >
          Sign In with Privy
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
          Fund, Bridge, Naira Ramp &amp; Links
        </h1>
        <p className="text-xs sm:text-sm text-zinc-400 mt-1">
          One unified money rail into Solana USDC &amp; ngPAY Virtual Cards
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-3 gap-2 glass-panel p-1.5 rounded-2xl max-w-2xl">
        {[
          { id: "bridge" as const, label: "Any-Chain Bridge", sub: "NEAR Intents" },
          { id: "naira" as const, label: "₦ Naira On/Off-Ramp", sub: "PAJ Cash Direct" },
          { id: "links" as const, label: "Pay-for-Me & Invoices", sub: "Solana Blinks" },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => {
              setTab(item.id);
              setError(null);
              setNotice(null);
            }}
            className={`py-2.5 px-3 rounded-xl text-left transition cursor-pointer ${
              tab === item.id
                ? "bg-emerald-500 text-black"
                : "text-zinc-300 hover:bg-white/[0.04]"
            }`}
          >
            <div className="font-bold text-xs sm:text-sm">{item.label}</div>
            <div
              className={`text-[10px] ${
                tab === item.id ? "text-black/75 font-semibold" : "text-zinc-500"
              }`}
            >
              {item.sub}
            </div>
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: NEAR INTENTS ANY-CHAIN BRIDGE */}
      {tab === "bridge" && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleBridgeQuote}
            className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg flex items-center gap-2">
                <Globe className="w-5 h-5 text-amber-400" />
                Bridge Any Chain → Solana USDC (EXACT_OUTPUT)
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                NEAR Intents 1Click
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Send USDT/USDC/ETH/BNB/TON/BTC from <strong>Tron, BSC, Base, Arbitrum, Polygon, Ethereum</strong>{" "}
              — even straight from a <strong>Binance, Bybit, OKX, Trust Wallet, or your multi-chain trading bot withdrawal</strong>.
              Zero SOL gas required; exact Solana USDC arrives automatically.
            </p>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Origin Chain &amp; Token
                </label>
                <select
                  value={originAsset}
                  onChange={(e) => setOriginAsset(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm outline-none"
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
                  Destination on Solana
                </label>
                <select
                  value={bridgeTarget}
                  onChange={(e) =>
                    setBridgeTarget(
                      e.target.value as "card_topup" | "new_card" | "wallet"
                    )
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm outline-none"
                >
                  {cards.length > 0 && (
                    <option value="card_topup">Top Up Virtual Card Directly</option>
                  )}
                  <option value="new_card">Issue + Fund New Online Virtual Card</option>
                  <option value="wallet">My ngPAY Solana Wallet (USDC)</option>
                </select>
              </div>
            </div>

            {bridgeTarget === "card_topup" && cards.length > 0 && (
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Target Virtual Card
                </label>
                <select
                  value={bridgeCardId}
                  onChange={(e) => setBridgeCardId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm outline-none"
                >
                  {cards.map((c) => (
                    <option key={c.id} value={c.vibedCardId}>
                      {c.label} (•••• {c.last4 || "····"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Exact Amount to Receive (USD)
                </label>
                <input
                  type="number"
                  min={5}
                  value={bridgeAmountUsd}
                  onChange={(e) => setBridgeAmountUsd(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono outline-none"
                />
                <div className="text-[11px] font-mono text-zinc-500 mt-1">
                  ≈ {formatNgn(bridgeAmountUsd * ngnOnRate)}
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Origin-Chain Refund Address
                </label>
                <input
                  value={refundAddress}
                  onChange={(e) => setRefundAddress(e.target.value)}
                  required
                  placeholder="0x... or T... (in case quote expires)"
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono outline-none"
                />
              </div>
            </div>

            <button
              disabled={bridgeLoading}
              type="submit"
              className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-black font-bold text-sm cursor-pointer"
            >
              {bridgeLoading
                ? "Requesting EXACT_OUTPUT Quote..."
                : "Generate One-Time Cross-Chain Deposit Address"}
            </button>
          </form>

          {/* Deposit Card */}
          <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="font-bold text-sm">Deposit Instructions</h3>
            {bridgeResult?.depositAddress ? (
              <div className="space-y-4">
                {bridgeResult.qrDataUrl && (
                  <img
                    src={bridgeResult.qrDataUrl}
                    alt="NEAR Intents Deposit QR"
                    className="w-44 h-44 mx-auto rounded-xl bg-white p-2"
                  />
                )}
                <div className="rounded-xl bg-black/40 border border-amber-400/30 p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Send Exactly</span>
                    <strong className="font-mono text-amber-300">
                      {bridgeResult.amountInFormatted} {bridgeResult.originSymbol}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Network</span>
                    <strong className="text-white">{bridgeResult.chainLabel}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Status</span>
                    <strong className="font-mono text-emerald-400">
                      {bridgeResult.status}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 bg-black/50 border border-white/10 rounded-xl p-3 font-mono text-xs">
                  <span className="truncate text-zinc-200">
                    {bridgeResult.depositAddress}
                  </span>
                  <button
                    onClick={() => copy("dep", bridgeResult.depositAddress!)}
                    className="text-amber-300 shrink-0 cursor-pointer"
                  >
                    {copied === "dep" ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={checkBridgeStatus}
                    className="flex-1 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Check Settlement
                  </button>
                  {!livemode && bridgeResult.intentId && (
                    <button
                      onClick={async () => {
                        await apiFetch("/api/sandbox", {
                          method: "POST",
                          body: JSON.stringify({
                            action: "simulate_bridge_complete",
                            intentId: bridgeResult.intentId,
                          }),
                        });
                        setBridgeResult((prev) =>
                          prev ? { ...prev, status: "SUCCESS" } : prev
                        );
                        setNotice("Simulated cross-chain settlement on Solana!");
                      }}
                      className="py-2 px-3 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-semibold cursor-pointer"
                    >
                      🧪 Simulate Arrived
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-zinc-500 leading-relaxed">
                Pick your origin chain (e.g., <strong>Tron TRC-20 USDT</strong> or{" "}
                <strong>BSC USDT</strong>) and enter the exact USD amount you
                want on Solana. NEAR Intents solvers guarantee{" "}
                <code>EXACT_OUTPUT</code> settlement so Vibed payments never
                underpay.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PAJ CASH NGN ON/OFF-RAMP */}
      {tab === "naira" && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="font-bold text-lg flex items-center gap-2">
                <Building2 className="w-5 h-5 text-emerald-400" />
                Naira (₦) On/Off-Ramp · PAJ Cash Production
              </h2>
              <div className="text-xs font-mono text-emerald-300">
                Buy: {formatNgn(ngnOnRate)}/$ · Sell: {formatNgn(ngnOffRate)}/$
              </div>
            </div>

            {/* PAJ Session OTP Banner */}
            {!hasPajSession && (
              <div className="rounded-2xl bg-emerald-500/[0.08] border border-emerald-500/25 p-4 space-y-3">
                <div className="text-xs font-semibold text-emerald-200">
                  Step 1: Verify your PAJ Cash session (1-time OTP via email or +234 phone)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={pajIdentifier}
                    onChange={(e) => setPajIdentifier(e.target.value)}
                    placeholder="you@email.com or +2348012345678"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono outline-none"
                  />
                  <button
                    disabled={pajBusy || !pajIdentifier}
                    onClick={handlePajInitiate}
                    className="px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    Send PAJ OTP
                  </button>
                </div>
                {pajOtpSent && (
                  <div className="flex gap-2">
                    <input
                      value={pajOtp}
                      onChange={(e) => setPajOtp(e.target.value)}
                      placeholder="Enter 4–6 digit OTP"
                      className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs font-mono outline-none"
                    />
                    <button
                      disabled={pajBusy || !pajOtp}
                      onClick={handlePajVerify}
                      className="px-4 py-2 rounded-xl bg-amber-400 text-black font-bold text-xs cursor-pointer"
                    >
                      Verify Session
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Onramp vs Offramp Switch */}
            <div className="grid grid-cols-2 gap-2 bg-black/40 p-1 rounded-xl border border-white/[0.06]">
              <button
                type="button"
                onClick={() => setPajMode("onramp")}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                  pajMode === "onramp"
                    ? "bg-emerald-500 text-black"
                    : "text-zinc-300"
                }`}
              >
                <ArrowDownToLine className="w-3.5 h-3.5" /> Deposit ₦ → Solana USDC
              </button>
              <button
                type="button"
                onClick={() => setPajMode("offramp")}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                  pajMode === "offramp"
                    ? "bg-amber-400 text-black"
                    : "text-zinc-300"
                }`}
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" /> Cash Out USDC → ₦ Bank
              </button>
            </div>

            <form onSubmit={handlePajOrder} className="space-y-4">
              {pajMode === "onramp" ? (
                <>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Amount in Naira (₦)
                    </label>
                    <input
                      type="number"
                      min={5000}
                      step={1000}
                      value={pajNgnAmount}
                      onChange={(e) => setPajNgnAmount(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-base font-mono font-bold outline-none"
                    />
                    <div className="text-xs text-emerald-300 font-mono mt-1.5">
                      You receive ≈{" "}
                      <strong>{formatUsd(pajNgnAmount / ngnOnRate)} USDC</strong>{" "}
                      on Solana → ready to load your virtual card or trade!
                    </div>
                  </div>
                  <button
                    disabled={pajBusy}
                    type="submit"
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm cursor-pointer disabled:opacity-50"
                  >
                    {pajBusy
                      ? "Creating PAJ Bank Transfer Account..."
                      : `Get ₦ Bank Transfer Details (${formatNgn(pajNgnAmount)})`}
                  </button>
                </>
              ) : (
                <>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">
                        Nigerian Bank (NIBSS NIP)
                      </label>
                      <select
                        value={selectedBankId}
                        onChange={(e) => {
                          setSelectedBankId(e.target.value);
                          setResolvedAccountName(null);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
                      >
                        {pajBanks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1">
                        10-Digit NUBAN Account Number
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          maxLength={10}
                          placeholder="0123456789"
                          className="flex-1 px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs font-mono outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleResolveBank}
                          className="px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer"
                        >
                          Verify
                        </button>
                      </div>
                    </div>
                  </div>

                  {resolvedAccountName && (
                    <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 rounded-xl font-semibold">
                      Account Name: {resolvedAccountName}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      USDC to Cash Out (Solana)
                    </label>
                    <input
                      type="number"
                      min={5}
                      value={pajUsdcAmount}
                      onChange={(e) => setPajUsdcAmount(Number(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-base font-mono font-bold outline-none"
                    />
                    <div className="text-xs text-amber-300 font-mono mt-1.5">
                      Instant Bank Payout ≈{" "}
                      <strong>{formatNgn(pajUsdcAmount * ngnOffRate)}</strong>
                    </div>
                  </div>

                  <button
                    disabled={pajBusy || !accountNumber}
                    type="submit"
                    className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-sm cursor-pointer disabled:opacity-50"
                  >
                    {pajBusy
                      ? "Creating PAJ Payout Order..."
                      : `Cash Out ${formatUsd(pajUsdcAmount)} → ${formatNgn(pajUsdcAmount * ngnOffRate)}`}
                  </button>
                </>
              )}
            </form>
          </div>

          {/* PAJ Orders History */}
          <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="font-bold text-sm">Recent PAJ Cash Orders</h3>
            {pajOrders.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Your NGN on-ramp bank transfer instructions and off-ramp payout
                orders appear here.
              </p>
            ) : (
              <div className="space-y-3">
                {pajOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-xl bg-black/40 border border-white/10 p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold uppercase text-emerald-300">
                        {ord.direction === "onramp"
                          ? "₦ → Solana USDC"
                          : "Solana USDC → ₦"}
                      </span>
                      <span className="font-mono px-2 py-0.5 rounded bg-white/10 text-[10px]">
                        {ord.status}
                      </span>
                    </div>
                    <div className="font-mono text-white">
                      {formatNgn(ord.ngnAmount)} ⇄ {formatUsd(ord.usdcAmount)}
                    </div>
                    {ord.depositAccount && (
                      <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-2.5 space-y-1">
                        <div className="text-emerald-200 font-semibold">
                          Transfer {formatNgn(ord.ngnAmount)} to:
                        </div>
                        <div className="font-mono">
                          {ord.depositBank} · <strong>{ord.depositAccount}</strong>
                        </div>
                        {ord.depositName && (
                          <div className="text-[11px] text-zinc-300">
                            {ord.depositName}
                          </div>
                        )}
                      </div>
                    )}
                    {ord.solDepositAddr && (
                      <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-2 space-y-1">
                        <div className="text-amber-200 font-semibold">
                          Send {ord.usdcAmount} USDC (Solana) to:
                        </div>
                        <div className="font-mono truncate">{ord.solDepositAddr}</div>
                      </div>
                    )}
                    {!livemode && ord.status !== "COMPLETED" && (
                      <button
                        onClick={async () => {
                          await apiFetch("/api/sandbox", {
                            method: "POST",
                            body: JSON.stringify({
                              action: "simulate_paj_complete",
                              orderId: ord.id,
                            }),
                          });
                          setNotice("Simulated PAJ bank transfer completed!");
                          loadData();
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:underline cursor-pointer"
                      >
                        <FlaskConical className="w-3 h-3" /> Simulate NIBSS
                        Transfer Completed (Judge Demo)
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: UNIFIED SHAREABLE ngPAY LINKS */}
      {tab === "links" && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateLink}
            className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-4"
          >
            <h2 className="font-bold text-lg flex items-center gap-2">
              <Link2 className="w-5 h-5 text-emerald-400" />
              Create Shareable ngPAY Link &amp; Solana Blink
            </h2>

            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "pay_for_me" as const, label: "Pay-for-Me / Diaspora" },
                { id: "invoice" as const, label: "Freelancer Invoice" },
                { id: "group_pool" as const, label: "Group Virtual Card" },
              ].map((m) => (
                <button
                  type="button"
                  key={m.id}
                  onClick={() => setLinkMode(m.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    linkMode === m.id
                      ? "bg-emerald-500/15 border-emerald-400 text-emerald-200"
                      : "bg-black/30 border-white/10 text-zinc-400"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Title</label>
              <input
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                required
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Note for Sponsor / Client / Group
              </label>
              <input
                value={linkDesc}
                onChange={(e) => setLinkDesc(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Target Amount (USD)
                </label>
                <input
                  type="number"
                  min={5}
                  value={linkUsd}
                  onChange={(e) => setLinkUsd(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Custom Slug (optional)
                </label>
                <input
                  value={linkSlug}
                  onChange={(e) => setLinkSlug(e.target.value.toLowerCase())}
                  placeholder="chidi-aws"
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono outline-none"
                />
              </div>
            </div>

            {cards.length > 0 && (
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Route Directly Into Virtual Card (optional)
                </label>
                <select
                  value={linkCardId}
                  onChange={(e) => setLinkCardId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
                >
                  <option value="">Issue New Online Virtual Card / Wallet</option>
                  {cards.map((c) => (
                    <option key={c.id} value={c.vibedCardId}>
                      {c.label} (•••• {c.last4 || "····"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {linkMode === "invoice" && (
              <div className="grid grid-cols-3 gap-2 bg-black/30 p-3 rounded-xl border border-white/[0.06] text-xs">
                <div>
                  <label className="text-zinc-400 block mb-1">Virtual Card %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={splitCardPct}
                    onChange={(e) => setSplitCardPct(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded bg-black/60 border border-white/10 font-mono"
                  />
                </div>
                <div>
                  <label className="text-zinc-400 block mb-1">Wallet %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={splitWalletPct}
                    onChange={(e) => setSplitWalletPct(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded bg-black/60 border border-white/10 font-mono"
                  />
                </div>
                <div>
                  <label className="text-zinc-400 block mb-1">₦ Bank %</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={splitNgnPct}
                    onChange={(e) => setSplitNgnPct(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded bg-black/60 border border-white/10 font-mono"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm cursor-pointer"
            >
              Generate Shareable Link &amp; Solana Blink
            </button>
          </form>

          {/* Existing Links */}
          <div className="lg:col-span-6 glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="font-bold text-sm">Your Active ngPAY Links</h3>
            {links.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Create a Pay-for-Me, Freelancer Invoice, or Group Virtual Card
                link to share on WhatsApp, Telegram, or X (Solana Blinks).
              </p>
            ) : (
              <div className="space-y-3">
                {links.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-xl bg-black/40 border border-white/10 p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-white">{l.title}</span>
                        <span className="ml-2 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] uppercase">
                          {l.mode.replace("_", " ")}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-emerald-400">
                        {formatUsd(l.targetUsd)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        href={`/p/${l.slug}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold"
                      >
                        Open Checkout <ExternalLink className="w-3 h-3" />
                      </Link>
                      <button
                        onClick={() => copy(`share-${l.id}`, l.shareUrl)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        {copied === `share-${l.id}` ? "Copied ✓" : "Copy Link"}
                      </button>
                      <button
                        onClick={() => copy(`blink-${l.id}`, l.blinkUrl)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-300 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" />
                        {copied === `blink-${l.id}` ? "Copied Blink ✓" : "Copy X Blink"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function FundPage() {
  return (
    <Suspense
      fallback={
        <div className="glass-panel rounded-2xl p-8 text-center text-sm text-zinc-400">
          Loading ngPAY Fund &amp; Links…
        </div>
      }
    >
      <FundPageInner />
    </Suspense>
  );
}
