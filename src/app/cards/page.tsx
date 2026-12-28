"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CreditCard,
  Plus,
  Eye,
  EyeOff,
  Snowflake,
  Smartphone,
  Shield,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  FlaskConical,
  AlertCircle,
  ArrowUpRight,
  Clock,
} from "lucide-react";
import { useNgpayAuth } from "@/components/Providers";
import { formatCardNumber, formatNgn, formatUsd } from "@/lib/format";

interface CardItem {
  id: string;
  vibedCardId: string;
  type: "online" | "standard";
  label: string;
  categoryTag: string;
  status: string;
  last4?: string | null;
  expiry?: string | null;
  balance_usd?: number | null;
  frozen: boolean;
  activationPending: boolean;
  wallet_method?: "link" | "none";
  number?: string;
  cvv?: string;
  billing_address?: string;
  details_url?: string;
}

interface CardTx {
  id: string;
  description: string;
  amount_usd: number;
  status: string;
  decline_reason?: string | null;
  date: string;
}

interface CardOtp {
  code: string;
  kind: string;
  received_at: string;
}

interface SelfPayCheckout {
  id: string;
  pay_amount: number;
  pay_address: string;
  checkout_url: string;
  solana_pay_url?: string;
  amount_usd: number;
  fee_usd?: number;
}

const PRESETS = [
  { label: "AI & Dev Tools (ChatGPT/Cursor/AWS)", tag: "ai_dev" as const, type: "online" as const },
  { label: "Ad Campaigns (Meta / Google Ads)", tag: "ads" as const, type: "online" as const },
  { label: "Global Shopping & Streaming", tag: "shopping" as const, type: "online" as const },
  { label: "Everyday Apple Pay / Google Pay", tag: "personal" as const, type: "standard" as const },
];

export default function CardsPage() {
  const { authenticated, login, apiFetch } = useNgpayAuth();
  const [cards, setCards] = useState<CardItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<{
    card: CardItem;
    transactions: CardTx[];
    codes: CardOtp[];
  } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [walletQr, setWalletQr] = useState<{
    status: "link" | "manual";
    wallet_link?: string;
    qrDataUrl?: string | null;
  } | null>(null);
  const [livemode, setLivemode] = useState(false);
  const [apiBalanceUsd, setApiBalanceUsd] = useState<number | null>(null);
  const [ngnRate, setNgnRate] = useState(1580);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Issue form state
  const [showCreate, setShowCreate] = useState(false);
  const [cardType, setCardType] = useState<"online" | "standard">("online");
  const [cardLabel, setCardLabel] = useState("AI & Dev Tools");
  const [categoryTag, setCategoryTag] = useState<
    "personal" | "ai_dev" | "ads" | "shopping" | "group"
  >("ai_dev");
  const [phone, setPhone] = useState("+234");
  const [initialTopup, setInitialTopup] = useState(10);
  const [fundingMode, setFundingMode] = useState<"balance" | "self_pay">("balance");
  const [checkout, setCheckout] = useState<SelfPayCheckout | null>(null);

  // Topup state
  const [topupAmount, setTopupAmount] = useState(20);
  const [topupMode, setTopupMode] = useState<"self_pay" | "balance">("balance");

  const loadCards = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    try {
      const res = await apiFetch("/api/cards");
      const data = await res.json();
      if (res.ok) {
        setCards(data.cards || []);
        setLivemode(Boolean(data.livemode));
        setApiBalanceUsd(data.apiBalanceUsd ?? null);
        if (!selectedId && data.cards?.length > 0) {
          setSelectedId(data.cards[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [authenticated, apiFetch, selectedId]);

  const loadDetail = useCallback(
    async (id: string, revealDetails = false) => {
      try {
        const res = await apiFetch(
          `/api/cards/${encodeURIComponent(id)}${revealDetails ? "?reveal=true" : ""}`
        );
        const data = await res.json();
        if (res.ok && data.card) {
          setSelectedDetail({
            card: data.card,
            transactions: data.transactions || [],
            codes: data.codes || [],
          });
          setRevealed(revealDetails);
          setError(null);
        } else if (data?.error?.message) {
          setError(data.error.message);
        }
      } catch {
        setError("Could not refresh virtual card details.");
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    fetch("/api/pricing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ngn?.onRampRate) setNgnRate(d.ngn.onRampRate);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  useEffect(() => {
    if (selectedId) {
      setRevealed(false);
      setWalletQr(null);
      loadDetail(selectedId, false);
    }
  }, [selectedId, loadDetail]);

  // Auto-poll every 30s if the selected virtual card is still activating
  useEffect(() => {
    if (!selectedId || !selectedDetail?.card?.activationPending) return;
    const timer = setInterval(() => {
      loadDetail(selectedId, false);
    }, 30_000);
    return () => clearInterval(timer);
  }, [selectedId, selectedDetail?.card?.activationPending, loadDetail]);

  // Auto-hide revealed card secrets after 60s
  useEffect(() => {
    if (!revealed || !selectedId) return;
    const t = setTimeout(() => {
      setRevealed(false);
      loadDetail(selectedId, false);
    }, 60_000);
    return () => clearTimeout(t);
  }, [revealed, selectedId, loadDetail]);

  const handleIssueCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCheckout(null);
    setLoading(true);
    try {
      const res = await apiFetch("/api/cards", {
        method: "POST",
        body: JSON.stringify({
          type: cardType,
          label: cardLabel,
          categoryTag,
          phone: cardType === "standard" ? phone : undefined,
          initialTopupUsd: Number(initialTopup),
          fundingMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Could not issue virtual card.");
        return;
      }
      if (data.payment) {
        setCheckout(data.payment);
        setNotice("Self-pay Solana USDC checkout generated! Pay below or simulate in Sandbox.");
      } else if (data.card) {
        setNotice(data.message || "Virtual card issued successfully!");
        setShowCreate(false);
        await loadCards();
        setSelectedId(data.card.id);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleFreezeToggle = async (card: CardItem) => {
    setError(null);
    const res = await apiFetch(`/api/cards/${card.id}/freeze`, {
      method: "POST",
      body: JSON.stringify({ frozen: !card.frozen }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message || "Could not update card freeze state.");
      return;
    }
    setNotice(!card.frozen ? "Virtual card frozen ❄️" : "Virtual card unfrozen ✅");
    await loadCards();
    await loadDetail(card.id, false);
  };

  const handleWalletCode = async (card: CardItem) => {
    setError(null);
    const res = await apiFetch(`/api/cards/${card.id}/wallet-code`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message || "Could not prepare Apple/Google Pay link.");
      return;
    }
    setWalletQr(data);
  };

  const handleTopup = async () => {
    if (!selectedDetail?.card) return;
    setError(null);
    setNotice(null);
    setCheckout(null);
    const res = await apiFetch(`/api/cards/${selectedDetail.card.id}/topup`, {
      method: "POST",
      body: JSON.stringify({ amountUsd: Number(topupAmount), mode: topupMode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message || "Top-up failed.");
      return;
    }
    if (data.payment) {
      setCheckout(data.payment);
      setNotice("Top-up checkout created! Pay with Solana USDC or bridge via NEAR Intents.");
    } else {
      setNotice(`Top-up of $${topupAmount} submitted (${data.topup?.status || "processing"}).`);
      await loadDetail(selectedDetail.card.id, false);
    }
  };

  const runSandboxAction = async (payload: Record<string, unknown>, successMsg: string) => {
    setError(null);
    setNotice(null);
    const res = await apiFetch("/api/sandbox", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message || "Sandbox action failed.");
      return;
    }
    setNotice(successMsg);
    await loadCards();
    if (selectedId) await loadDetail(selectedId, false);
  };

  const copyVal = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1500);
  };

  if (!authenticated) {
    return (
      <div className="glass-panel rounded-3xl p-10 text-center space-y-4 max-w-lg mx-auto my-12">
        <CreditCard className="w-10 h-10 text-emerald-400 mx-auto" />
        <h1 className="text-2xl font-bold">Sign in to manage ngPAY Virtual Cards</h1>
        <p className="text-sm text-zinc-400">
          Issue $10.05 online virtual cards or $20.10 Apple Pay / Google Pay
          virtual cards in under a minute — no ID or documents required.
        </p>
        <button
          onClick={login}
          className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm cursor-pointer"
        >
          Sign In with Privy
        </button>
      </div>
    );
  }

  const activeCard = selectedDetail?.card;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Virtual Cards Hub
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Unlimited virtual cards per user · $10,000/tx · $300,000/mo · Live
            3-D Secure OTP &amp; Telegram alerts
          </p>
        </div>
        <div className="flex items-center gap-2">
          {apiBalanceUsd !== null && (
            <div className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs font-mono">
              API Pool: <strong className="text-emerald-400">{formatUsd(apiBalanceUsd)}</strong>
            </div>
          )}
          <button
            onClick={() => setShowCreate((s) => !s)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Virtual Card
          </button>
        </div>
      </div>

      {/* Alerts */}
      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {/* Judge Sandbox Simulation Bar */}
      {!livemode && activeCard && (
        <div className="rounded-2xl bg-amber-500/[0.07] border border-amber-500/25 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-200">
            <FlaskConical className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Judge Sandbox Controls:</strong> Test live Vibed card
              activation, purchases, declines &amp; webhooks without real money.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {activeCard.activationPending && (
              <button
                onClick={() =>
                  runSandboxAction(
                    { action: "activate_card", cardId: activeCard.vibedCardId },
                    "Sandbox virtual card activated immediately!"
                  )
                }
                className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black text-xs font-bold cursor-pointer"
              >
                ⚡ Activate Now
              </button>
            )}
            <button
              onClick={() =>
                runSandboxAction(
                  {
                    action: "simulate_tx",
                    cardId: activeCard.vibedCardId,
                    amountUsd: 20,
                    merchant: "OPENAI *CHATGPT PLUS",
                    outcome: "approved",
                  },
                  "Simulated $20.00 ChatGPT Plus approved purchase!"
                )
              }
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer"
            >
              Simulate $20 ChatGPT Spend
            </button>
            <button
              onClick={() =>
                runSandboxAction(
                  {
                    action: "simulate_tx",
                    cardId: activeCard.vibedCardId,
                    amountUsd: 120,
                    merchant: "AWS CLOUD BILLING",
                    outcome: "declined",
                  },
                  "Simulated $120.00 decline (check activity & Telegram alert)!"
                )
              }
              className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-200 text-xs font-semibold cursor-pointer"
            >
              Simulate Decline
            </button>
          </div>
        </div>
      )}

      {/* Self-Pay Solana USDC Checkout Modal Box */}
      {checkout && (
        <div className="glass-panel rounded-2xl p-5 border-emerald-500/40 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-emerald-300">
              Solana USDC Payment Ready — {formatUsd(checkout.pay_amount)} (≈{" "}
              {formatNgn(checkout.pay_amount * ngnRate)})
            </h3>
            <button
              onClick={() => setCheckout(null)}
              className="text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="text-xs text-zinc-300 font-mono bg-black/40 p-3 rounded-xl flex items-center justify-between gap-2">
            <span className="truncate">{checkout.pay_address}</span>
            <button
              onClick={() => copyVal("pay_addr", checkout.pay_address)}
              className="text-emerald-400 shrink-0 cursor-pointer"
            >
              {copiedField === "pay_addr" ? "Copied ✓" : "Copy USDC Address"}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={checkout.checkout_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold text-xs"
            >
              Open Vibed Checkout <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <Link
              href="/fund?tab=bridge"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/20 text-amber-300 font-semibold text-xs"
            >
              Pay from Tron/BSC/Base (NEAR Intents)
            </Link>
            {!livemode && (
              <button
                onClick={() =>
                  runSandboxAction(
                    { action: "pay_payment", paymentId: checkout.id },
                    "Sandbox payment marked PAID! Card issuing / loading now."
                  )
                }
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
              >
                🧪 Simulate Paid (Sandbox)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Create New Virtual Card Panel */}
      {showCreate && (
        <form
          onSubmit={handleIssueCard}
          className="glass-panel rounded-2xl p-6 space-y-5 border-emerald-500/30"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg">Issue a New ngPAY Virtual Card</h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>

          {/* Preset chips */}
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                type="button"
                key={p.label}
                onClick={() => {
                  setCardLabel(p.label.slice(0, 48));
                  setCategoryTag(p.tag);
                  setCardType(p.type);
                  setInitialTopup(p.type === "standard" ? 10 : 10);
                }}
                className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-emerald-500/15 border border-white/10 text-xs text-zinc-200 cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Card tier selector */}
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setCardType("online");
                if (initialTopup < 5) setInitialTopup(5);
              }}
              className={`text-left p-4 rounded-xl border transition cursor-pointer ${
                cardType === "online"
                  ? "bg-emerald-500/10 border-emerald-400"
                  : "bg-black/30 border-white/10"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm">Online Virtual Card</span>
                <span className="font-mono text-emerald-400 font-bold text-sm">
                  $10.05
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                Instant · No phone needed · Min $5 top-up · Best for ChatGPT,
                Cursor, AWS, Meta Ads &amp; online stores.
              </p>
              <div className="text-[11px] font-mono text-zinc-500 mt-1.5">
                ≈ {formatNgn(10.05 * ngnRate)} one-time
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setCardType("standard");
                if (initialTopup < 10) setInitialTopup(10);
              }}
              className={`text-left p-4 rounded-xl border transition cursor-pointer ${
                cardType === "standard"
                  ? "bg-emerald-500/10 border-emerald-400"
                  : "bg-black/30 border-white/10"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm">
                  Tap-to-Pay Virtual Card
                </span>
                <span className="font-mono text-amber-400 font-bold text-sm">
                  $20.10
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                Apple Pay &amp; Google Pay ready · 3% top-up · Min $10 first
                load · International phone only (no ID/KYC).
              </p>
              <div className="text-[11px] font-mono text-zinc-500 mt-1.5">
                ≈ {formatNgn(20.1 * ngnRate)} one-time
              </div>
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Card Label (up to 50 chars)
              </label>
              <input
                value={cardLabel}
                onChange={(e) => setCardLabel(e.target.value)}
                required
                maxLength={50}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm focus:border-emerald-400 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Starting Load (USD · min ${cardType === "standard" ? 10 : 5})
              </label>
              <input
                type="number"
                min={cardType === "standard" ? 10 : 5}
                step="1"
                value={initialTopup}
                onChange={(e) => setInitialTopup(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono focus:border-emerald-400 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Funding Method
              </label>
              <select
                value={fundingMode}
                onChange={(e) =>
                  setFundingMode(e.target.value as "balance" | "self_pay")
                }
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm outline-none"
              >
                <option value="balance">API Balance (Instant / Sandbox)</option>
                <option value="self_pay">Self-Pay USDC Checkout (0–3% fee)</option>
              </select>
            </div>
          </div>

          {cardType === "standard" && (
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Cardholder Mobile Number (International E.164, e.g. +2348012345678)
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                placeholder="+2348012345678"
                className="w-full sm:w-80 px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 text-sm font-mono focus:border-emerald-400 outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <div className="text-xs text-zinc-400 font-mono">
              Est. Total:{" "}
              <strong className="text-white">
                {formatUsd(
                  (cardType === "online" ? 10.05 : 20.1) +
                    initialTopup * (cardType === "online" ? 1.038 : 1.03)
                )}
              </strong>{" "}
              (≈{" "}
              {formatNgn(
                ((cardType === "online" ? 10.05 : 20.1) +
                  initialTopup * (cardType === "online" ? 1.038 : 1.03)) *
                  ngnRate
              )}
              )
            </div>
            <button
              disabled={loading}
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-bold text-sm cursor-pointer"
            >
              {loading ? "Issuing..." : "Confirm & Issue Virtual Card"}
            </button>
          </div>
        </form>
      )}

      {/* Main Split: Card List + Selected Card Inspector */}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-3">
          {cards.length === 0 ? (
            <div className="glass-panel rounded-2xl p-6 text-center space-y-3">
              <CreditCard className="w-8 h-8 text-zinc-500 mx-auto" />
              <div className="text-sm font-semibold">No virtual cards yet</div>
              <p className="text-xs text-zinc-400">
                Create your first Online ($10.05) or Apple/Google Pay ($20.10)
                virtual card above.
              </p>
              <button
                onClick={() => setShowCreate(true)}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold text-xs cursor-pointer"
              >
                + Issue First Virtual Card
              </button>
            </div>
          ) : (
            cards.map((c) => {
              const active = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left p-4 rounded-2xl border transition cursor-pointer ${
                    active
                      ? "bg-emerald-500/10 border-emerald-400/60"
                      : "glass-panel hover:border-white/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm truncate">{c.label}</span>
                    <span
                      className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-md ${
                        c.frozen
                          ? "bg-sky-500/20 text-sky-300"
                          : c.activationPending
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      {c.frozen
                        ? "Frozen"
                        : c.activationPending
                          ? "Activating"
                          : "Active"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-3">
                    <span className="font-mono text-xs text-zinc-400">
                      •••• {c.last4 || "····"} ·{" "}
                      {c.type === "standard" ? "Apple/GPay" : "Online"}
                    </span>
                    <span className="font-mono font-bold text-sm text-white">
                      {c.balance_usd !== null && c.balance_usd !== undefined
                        ? formatUsd(c.balance_usd)
                        : "—"}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Card Inspector */}
        <div className="lg:col-span-8 space-y-5">
          {activeCard ? (
            <>
              {/* Visual Virtual Card */}
              <div
                className={`rounded-3xl p-6 sm:p-8 space-y-6 ${
                  activeCard.type === "standard"
                    ? "virtual-card-surface"
                    : "virtual-card-online"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-xs uppercase tracking-widest text-emerald-300 font-bold">
                      ngPAY VIRTUAL CARD ·{" "}
                      {activeCard.type === "standard"
                        ? "APPLE PAY & GOOGLE PAY"
                        : "ONLINE SHOPPING"}
                    </div>
                    <div className="text-lg font-bold mt-0.5">
                      {activeCard.label}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl sm:text-3xl font-extrabold font-mono">
                      {activeCard.balance_usd !== null &&
                      activeCard.balance_usd !== undefined
                        ? formatUsd(activeCard.balance_usd)
                        : "Activating…"}
                    </div>
                    {activeCard.balance_usd !== null &&
                      activeCard.balance_usd !== undefined && (
                        <div className="text-xs font-mono text-zinc-400">
                          ≈ {formatNgn(activeCard.balance_usd * ngnRate)}
                        </div>
                      )}
                  </div>
                </div>

                {activeCard.activationPending && (
                  <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 p-3 text-xs text-amber-200 flex items-center gap-2">
                    <Clock className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
                    <span>
                      Switching on after first top-up (polling every 30s). Card
                      details and Apple/Google Pay unlock automatically once active.
                    </span>
                  </div>
                )}

                {/* Card PAN / Details */}
                <div className="space-y-2">
                  <div className="font-mono text-lg sm:text-2xl tracking-[0.18em] text-white">
                    {revealed && activeCard.number
                      ? formatCardNumber(activeCard.number)
                      : `•••• •••• •••• ${activeCard.last4 || "••••"}`}
                  </div>
                  <div className="flex flex-wrap items-center gap-6 text-xs font-mono text-zinc-300">
                    <span>
                      EXP: <strong>{activeCard.expiry || "••/••"}</strong>
                    </span>
                    <span>
                      CVV: <strong>{revealed && activeCard.cvv ? activeCard.cvv : "•••"}</strong>
                    </span>
                    {revealed && activeCard.number && (
                      <button
                        onClick={() => copyVal("pan", activeCard.number!)}
                        className="inline-flex items-center gap-1 text-emerald-300 hover:underline cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedField === "pan" ? "Copied PAN ✓" : "Copy Number"}
                      </button>
                    )}
                  </div>
                  {revealed && activeCard.billing_address && (
                    <div className="text-xs text-zinc-400 pt-1">
                      Billing Address:{" "}
                      <span className="text-zinc-200">
                        {activeCard.billing_address}
                      </span>
                    </div>
                  )}
                  {revealed && activeCard.details_url && (
                    <a
                      href={activeCard.details_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold text-xs"
                    >
                      Open Single-Use Secure Card Details{" "}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {/* Action Controls */}
                <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                  <button
                    onClick={() => loadDetail(activeCard.id, !revealed)}
                    disabled={activeCard.activationPending}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-semibold cursor-pointer"
                  >
                    {revealed ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" /> Hide Details
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" /> Show Card Details
                      </>
                    )}
                  </button>

                  {activeCard.type === "standard" && (
                    <button
                      onClick={() => handleWalletCode(activeCard)}
                      disabled={activeCard.activationPending}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-200 text-xs font-semibold cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      Add to Apple / Google Pay
                    </button>
                  )}

                  <button
                    onClick={() => handleFreezeToggle(activeCard)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-xs font-semibold cursor-pointer"
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    {activeCard.frozen ? "Unfreeze Card" : "Freeze Card"}
                  </button>

                  <button
                    onClick={() => loadDetail(activeCard.id, revealed)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-zinc-300 text-xs cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                </div>
              </div>

              {/* Apple Pay / Google Pay Link or QR */}
              {walletQr && (
                <div className="glass-panel rounded-2xl p-5 flex flex-col sm:flex-row items-center gap-5 border-emerald-500/30">
                  {walletQr.qrDataUrl && (
                    <img
                      src={walletQr.qrDataUrl}
                      alt="Scan to add virtual card to Apple Pay or Google Pay"
                      className="w-36 h-36 rounded-xl bg-white p-1.5"
                    />
                  )}
                  <div className="space-y-2 text-xs flex-1">
                    <h3 className="font-bold text-sm text-emerald-300">
                      Add Virtual Card to Apple Pay / Google Pay
                    </h3>
                    {walletQr.status === "link" && walletQr.wallet_link ? (
                      <>
                        <p className="text-zinc-300">
                          On mobile, tap the button below. On desktop, scan this
                          short-lived QR code with your phone camera (never stored).
                        </p>
                        <a
                          href={walletQr.wallet_link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold"
                        >
                          Open Wallet Link <ArrowUpRight className="w-3.5 h-3.5" />
                        </a>
                      </>
                    ) : (
                      <p className="text-zinc-300">
                        This card uses manual wallet provisioning: click{" "}
                        <strong>Show Card Details</strong> and enter the card
                        number, expiry, and CVV in Apple Wallet or Google Wallet.
                        Any verification code will appear in the 3-D Secure panel
                        below and in <strong>@ngPAY_bot</strong>.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Top-Up + 3DS Codes + Activity */}
              <div className="grid md:grid-cols-2 gap-4">
                {/* Top-Up Box */}
                <div className="glass-panel rounded-2xl p-5 space-y-3">
                  <h3 className="font-bold text-sm">Top Up This Virtual Card</h3>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={activeCard.type === "online" ? 5 : 9}
                      value={topupAmount}
                      onChange={(e) => setTopupAmount(Number(e.target.value))}
                      className="w-28 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-sm font-mono outline-none"
                    />
                    <select
                      value={topupMode}
                      onChange={(e) =>
                        setTopupMode(e.target.value as "self_pay" | "balance")
                      }
                      className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
                    >
                      <option value="balance">API Balance (Instant)</option>
                      <option value="self_pay">Solana USDC Self-Pay</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>≈ {formatNgn(topupAmount * ngnRate)}</span>
                    <button
                      onClick={handleTopup}
                      className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs cursor-pointer"
                    >
                      Top Up {formatUsd(topupAmount)}
                    </button>
                  </div>
                  <div className="flex gap-3 pt-1 text-[11px]">
                    <Link href="/fund?tab=naira" className="text-emerald-400 hover:underline">
                      Fund with ₦ Naira (PAJ) →
                    </Link>
                    <Link href="/fund?tab=bridge" className="text-amber-400 hover:underline">
                      Fund from Tron/BSC/Base →
                    </Link>
                  </div>
                </div>

                {/* 3DS OTP Codes */}
                <div className="glass-panel rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm flex items-center gap-1.5">
                      <Shield className="w-4 h-4 text-emerald-400" />
                      3-D Secure Verification Codes
                    </h3>
                    <button
                      onClick={() => loadDetail(activeCard.id, revealed)}
                      className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Refresh
                    </button>
                  </div>
                  {selectedDetail?.codes && selectedDetail.codes.length > 0 ? (
                    <div className="space-y-2">
                      {selectedDetail.codes.map((c, idx) => (
                        <div
                          key={`${c.code}-${idx}`}
                          className="flex items-center justify-between bg-black/40 border border-emerald-500/25 rounded-xl px-3.5 py-2.5"
                        >
                          <div>
                            <div className="font-mono text-lg font-extrabold tracking-widest text-emerald-300">
                              {c.code}
                            </div>
                            <div className="text-[10px] text-zinc-400">
                              {c.kind} · {new Date(c.received_at).toLocaleTimeString()}
                            </div>
                          </div>
                          <button
                            onClick={() => copyVal(`otp-${idx}`, c.code)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-semibold cursor-pointer"
                          >
                            {copiedField === `otp-${idx}` ? "Copied" : "Copy"}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No codes in the last 30 minutes. When a merchant asks for a
                      3DS code, it appears right here and pushes to{" "}
                      <strong>@ngPAY_bot</strong>.
                    </p>
                  )}
                </div>
              </div>

              {/* Card Activity Feed */}
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm">Virtual Card Activity</h3>
                {selectedDetail?.transactions &&
                selectedDetail.transactions.length > 0 ? (
                  <div className="divide-y divide-white/[0.06]">
                    {selectedDetail.transactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="py-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-white">
                            {tx.description}
                          </div>
                          <div className="text-zinc-500 mt-0.5">
                            {new Date(tx.date).toLocaleString()}
                            {tx.decline_reason && (
                              <span className="ml-2 text-red-400">
                                · Declined: {tx.decline_reason}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div
                            className={`font-bold ${
                              tx.status === "declined"
                                ? "text-red-400 line-through"
                                : tx.amount_usd < 0
                                  ? "text-white"
                                  : "text-emerald-400"
                            }`}
                          >
                            {tx.amount_usd >= 0 ? "+" : ""}
                            {formatUsd(tx.amount_usd)}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {formatNgn(Math.abs(tx.amount_usd) * ngnRate)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">
                    No transactions yet. Use the Sandbox controls above or make a
                    purchase to see live webhook updates here.
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="glass-panel rounded-2xl p-10 text-center text-sm text-zinc-400">
              Select a virtual card or issue a new one to inspect details, 3DS
              codes, Apple/Google Pay links, and live activity.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
