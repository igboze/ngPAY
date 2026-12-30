"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { ConfirmActionModal } from "@/components/ConfirmActionModal";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";
import { formatNgn, formatUsd, shortenStellar } from "@/lib/format";
import { humanizeError, type HumanError } from "@/lib/human-errors";
import { validateStellarAddress } from "@/lib/stellar-config";
import type { PajOrderRecord, PajStatusSnapshot } from "@/lib/paj";

export function PajNgnRampPanel() {
  const { publicKey, openWalletModal } = useStellarWallet();
  const { haptic } = useTelegram();

  const [snap, setSnap] = useState<PajStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"onramp" | "offramp">("onramp");

  // On-ramp inputs (NGN -> Stellar USDC)
  const [ngnInput, setNgnInput] = useState<string>("20000");
  const [recipientStellar, setRecipientStellar] = useState<string>("");

  // Off-ramp inputs (Stellar USDC -> Nigerian Bank)
  const [usdcInput, setUsdcInput] = useState<string>("25");
  const [bankCode, setBankCode] = useState<string>("000013");
  const [accountNumber, setAccountNumber] = useState<string>("");
  const [narration, setNarration] = useState<string>("");

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [error, setError] = useState<HumanError | null>(null);
  const [order, setOrder] = useState<PajOrderRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    try {
      const res = await fetch("/api/paj");
      const data = await res.json();
      if (res.ok && data?.rates) {
        setSnap(data);
        if (data.banks?.length && !data.banks.some((b: { code: string }) => b.code === bankCode)) {
          setBankCode(data.banks[0].code);
        }
      }
    } catch {
      // ignore transient network fetch error
    } finally {
      setLoading(false);
    }
  }, [bankCode]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    if (publicKey && !recipientStellar) {
      setRecipientStellar(publicKey);
    }
  }, [publicKey, recipientStellar]);

  const copyText = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    haptic("light");
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const onRampRate = snap?.rates.onRampRate ?? 1492;
  const offRampRate = snap?.rates.offRampRate ?? 1474;

  const ngnVal = Number(ngnInput);
  const onrampValid = Number.isFinite(ngnVal) && ngnVal >= 1000;
  const estUsdcReceive = onrampValid ? ngnVal / onRampRate : 0;

  const usdcVal = Number(usdcInput);
  const offrampValid = Number.isFinite(usdcVal) && usdcVal >= 1;
  const estNgnPayout = offrampValid ? Math.round(usdcVal * offRampRate) : 0;

  const selectedBank = snap?.banks.find((b) => b.code === bankCode);
  const stellarErr = recipientStellar.trim()
    ? validateStellarAddress(recipientStellar, "Destination Stellar wallet")
    : null;
  const nubanClean = accountNumber.replace(/\s+/g, "");
  const nubanErr =
    nubanClean && !/^\d{10}$/.test(nubanClean)
      ? "Enter a 10-digit Nigerian NUBAN account number."
      : null;

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOrder(null);

    if (tab === "onramp") {
      if (!onrampValid) {
        setError({
          code: "INVALID_AMOUNT",
          message: "Minimum Naira deposit is ₦1,000.",
          nextStep: "Enter ₦1,000 or more to quote or open an on-ramp order.",
        });
        return;
      }
      const addrErr = validateStellarAddress(
        recipientStellar,
        "Destination Stellar wallet"
      );
      if (addrErr) {
        setError({
          code: "INVALID_ADDRESS",
          message: addrErr,
          nextStep:
            "Connect your Stellar wallet above or paste a valid 56-character G... address.",
        });
        return;
      }
    } else {
      if (!offrampValid) {
        setError({
          code: "INVALID_AMOUNT",
          message: "Minimum payout amount is $1.00 USDC.",
          nextStep: "Enter $1.00 or more to withdraw to your Nigerian bank.",
        });
        return;
      }
      if (!/^\d{10}$/.test(nubanClean)) {
        setError({
          code: "INVALID_NUBAN",
          message: "Enter a valid 10-digit Nigerian bank account number.",
          nextStep: "Check your NUBAN account number and selected bank.",
        });
        return;
      }
    }

    setConfirmOpen(true);
  };

  const handleConfirmedCreate = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload =
        tab === "onramp"
          ? {
              action: "onramp",
              fiatAmountNgn: Math.round(ngnVal),
              recipientStellar: recipientStellar.trim(),
            }
          : {
              action: "offramp",
              amountUsdc: Number(usdcVal.toFixed(2)),
              bankCode,
              bankName: selectedBank?.name,
              accountNumber: nubanClean,
              narration: narration.trim() || undefined,
            };

      const res = await fetch("/api/paj", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.order) {
        throw new Error(json?.error || "Could not create Paj Cash order");
      }
      setOrder(json.order);
      setConfirmOpen(false);
      haptic("success");
    } catch (err) {
      setConfirmOpen(false);
      setError(humanizeError(err, { surface: "rails" }));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const refreshOrderStatus = async () => {
    if (!order || order.mode !== "live_stellar") return;
    setCheckingStatus(true);
    try {
      const res = await fetch(
        `/api/paj?orderId=${encodeURIComponent(order.id)}`
      );
      const data = await res.json();
      if (res.ok && data?.transaction?.status) {
        setOrder((prev) =>
          prev ? { ...prev, status: String(data.transaction.status) } : prev
        );
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  return (
    <section className="orbit-card rounded-3xl p-5 sm:p-7 space-y-6">
      {/* Header + Honest Live vs Preview Status */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="mono-label text-[#34D399]">
            Nigeria NGN On / Off-Ramp · Powered by Paj Cash v2
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#F3F7F5] flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#10B981] shrink-0" />
            Move Between Nigerian Banks (NGN) &amp; Stellar USDC
          </h2>
        </div>

        <span
          className={`px-3 py-1 rounded-lg font-mono text-xs font-bold shrink-0 border ${
            snap?.canExecuteLiveOrders
              ? "bg-[#10B981]/15 border-[#10B981]/40 text-[#34D399]"
              : "bg-[#F59E0B]/12 border-[#F59E0B]/40 text-[#F59E0B]"
          }`}
        >
          {loading
            ? "CHECKING PAJ..."
            : snap?.canExecuteLiveOrders
            ? "LIVE STELLAR ORDERS"
            : "LIVE RATES · ADAPTER PREVIEW"}
        </span>
      </div>

      {/* Live Buy & Sell NGN Rates from Paj Cash */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-[#050908]/85 border border-white/[0.08] p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[#9FB3AA]">
              Cash-In Rate (NGN → USDC)
            </div>
            {loading ? (
              <div className="h-7 w-32 bg-white/[0.08] rounded animate-pulse mt-1" />
            ) : (
              <div className="text-xl font-extrabold font-mono text-[#F3F7F5] mt-0.5">
                {formatNgn(onRampRate)}
                <span className="text-xs text-[#9FB3AA] font-normal">
                  {" "}
                  / $1 USDC
                </span>
              </div>
            )}
          </div>
          <ArrowDownToLine className="w-5 h-5 text-[#10B981] shrink-0" />
        </div>

        <div className="rounded-2xl bg-[#050908]/85 border border-white/[0.08] p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[#9FB3AA]">
              Cash-Out Rate (USDC → NGN Bank)
            </div>
            {loading ? (
              <div className="h-7 w-32 bg-white/[0.08] rounded animate-pulse mt-1" />
            ) : (
              <div className="text-xl font-extrabold font-mono text-[#F3F7F5] mt-0.5">
                {formatNgn(offRampRate)}
                <span className="text-xs text-[#9FB3AA] font-normal">
                  {" "}
                  / $1 USDC
                </span>
              </div>
            )}
          </div>
          <ArrowUpFromLine className="w-5 h-5 text-[#F59E0B] shrink-0" />
        </div>
      </div>

      {/* Mode Transparency Notice */}
      {snap && !snap.canExecuteLiveOrders && (
        <div className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 px-4 py-3 text-xs text-[#F3F7F5] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <strong className="text-[#F59E0B]">
              Live Paj Cash NGN rates active — order execution is in preview mode.
            </strong>
            <p className="text-[#9FB3AA] leading-relaxed">
              {snap.statusMessage} No real Naira or real bank accounts are
              charged in preview mode.
            </p>
          </div>
        </div>
      )}

      {/* Mode Switcher: Buy USDC (On-Ramp) vs Withdraw to Bank (Off-Ramp) */}
      <div className="flex items-center gap-1.5 bg-[#050908] p-1 rounded-xl border border-white/[0.08]">
        <button
          type="button"
          onClick={() => {
            setTab("onramp");
            setError(null);
            setOrder(null);
          }}
          className={`flex-1 min-h-[42px] py-2 px-3 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
            tab === "onramp"
              ? "bg-[#10B981] text-[#050908]"
              : "text-[#9FB3AA] hover:text-[#F3F7F5]"
          }`}
        >
          <ArrowDownToLine className="w-4 h-4" />
          Buy USDC with Naira
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("offramp");
            setError(null);
            setOrder(null);
          }}
          className={`flex-1 min-h-[42px] py-2 px-3 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
            tab === "offramp"
              ? "bg-[#F59E0B] text-[#050908]"
              : "text-[#9FB3AA] hover:text-[#F3F7F5]"
          }`}
        >
          <ArrowUpFromLine className="w-4 h-4" />
          Cash Out to Bank
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-4 text-xs text-[#F87171] space-y-1">
          <div className="flex items-start gap-2 font-bold">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error.message}</span>
          </div>
          <p className="text-[#F3F7F5]/85 pl-6">{error.nextStep}</p>
        </div>
      )}

      {/* Interactive Form */}
      <form onSubmit={handleRequestSubmit} className="space-y-4">
        {tab === "onramp" ? (
          <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#9FB3AA]">
                  How much Naira (NGN) do you want to convert?
                </label>
                <div className="flex items-center gap-1.5">
                  {[5000, 20000, 50000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setNgnInput(String(amt))}
                      className="px-2.5 py-1 rounded-lg bg-[#050908] hover:bg-white/[0.06] border border-white/[0.1] font-mono text-xs text-[#F3F7F5] cursor-pointer"
                    >
                      {formatNgn(amt)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-full sm:w-56">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-[#9FB3AA]">
                    ₦
                  </span>
                  <input
                    type="number"
                    min={1000}
                    step={500}
                    value={ngnInput}
                    onChange={(e) => setNgnInput(e.target.value)}
                    placeholder="e.g. 20000"
                    className="w-full min-h-[46px] pl-8 pr-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-base font-bold text-[#F3F7F5] outline-none focus:border-[#10B981]"
                  />
                </div>
                <div className="text-xs font-mono text-[#9FB3AA]">
                  You receive ≈{" "}
                  <strong className="text-[#34D399] text-sm">
                    {formatUsd(estUsdcReceive)} USDC
                  </strong>{" "}
                  on Stellar
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#9FB3AA]">
                  Destination Stellar Wallet (starts with G)
                </label>
                {publicKey ? (
                  <button
                    type="button"
                    onClick={() => setRecipientStellar(publicKey)}
                    className="text-xs text-[#34D399] hover:underline font-semibold cursor-pointer"
                  >
                    Use my connected wallet ({shortenStellar(publicKey, 4)})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openWalletModal}
                    className="text-xs text-[#34D399] hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    Connect Stellar Wallet
                  </button>
                )}
              </div>
              <input
                value={recipientStellar}
                onChange={(e) => setRecipientStellar(e.target.value)}
                required
                placeholder="Paste your Stellar G... address"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50 outline-none focus:border-[#10B981]"
              />
              {stellarErr && (
                <p className="text-xs text-[#F87171]">{stellarErr}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] py-3.5 px-5 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer transition"
            >
              {busy
                ? "Opening Paj Cash On-Ramp..."
                : snap?.canExecuteLiveOrders
                ? `Review & Generate NGN Transfer Account (${formatNgn(ngnVal)})`
                : `Preview NGN → Stellar USDC Quote (${formatNgn(ngnVal)})`}
            </button>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#9FB3AA]">
                  How much Stellar USDC do you want to cash out?
                </label>
                <div className="flex items-center gap-1.5">
                  {[5, 25, 100].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setUsdcInput(String(amt))}
                      className="px-2.5 py-1 rounded-lg bg-[#050908] hover:bg-white/[0.06] border border-white/[0.1] font-mono text-xs text-[#F3F7F5] cursor-pointer"
                    >
                      ${amt}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-full sm:w-56">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-[#9FB3AA]">
                    $
                  </span>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={usdcInput}
                    onChange={(e) => setUsdcInput(e.target.value)}
                    placeholder="e.g. 25"
                    className="w-full min-h-[46px] pl-8 pr-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-base font-bold text-[#F3F7F5] outline-none focus:border-[#F59E0B]"
                  />
                </div>
                <div className="text-xs font-mono text-[#9FB3AA]">
                  Bank receives ≈{" "}
                  <strong className="text-[#F59E0B] text-sm">
                    {formatNgn(estNgnPayout)}
                  </strong>{" "}
                  via NIBSS
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  Nigerian Bank {snap?.banksLive ? "(Live Paj list)" : ""}
                </label>
                <select
                  value={bankCode}
                  onChange={(e) => setBankCode(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] text-xs sm:text-sm text-[#F3F7F5] outline-none focus:border-[#F59E0B]"
                >
                  {(snap?.banks || []).map((b) => (
                    <option key={b.code + b.id} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  10-Digit Account Number (NUBAN)
                </label>
                <input
                  value={accountNumber}
                  onChange={(e) =>
                    setAccountNumber(e.target.value.replace(/[^\d]/g, "").slice(0, 10))
                  }
                  required
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="e.g. 0123456789"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5] placeholder:text-[#9FB3AA]/50 outline-none focus:border-[#F59E0B]"
                />
                {nubanErr && (
                  <p className="text-xs text-[#F87171] mt-1">{nubanErr}</p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                Bank statement note (optional)
              </label>
              <input
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
                maxLength={80}
                placeholder="e.g. April freelance payout"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50 outline-none focus:border-[#F59E0B]"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] py-3.5 px-5 rounded-xl bg-[#F59E0B] hover:bg-[#F59E0B]/90 disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer transition"
            >
              {busy
                ? "Confirming Nigerian Bank Account..."
                : snap?.canExecuteLiveOrders
                ? `Review & Cash Out ${formatUsd(usdcVal)} → ${formatNgn(estNgnPayout)}`
                : `Preview Cash-Out Quote (${formatUsd(usdcVal)} → ${formatNgn(estNgnPayout)})`}
            </button>
          </>
        )}
      </form>

      {/* Created Order / Preview Result Card */}
      {order && (
        <div
          className={`rounded-2xl p-5 space-y-3.5 text-xs border ${
            order.mode === "live_stellar"
              ? "bg-[#10B981]/10 border-[#10B981]/40"
              : "bg-[#050908] border-[#F59E0B]/40"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`font-extrabold text-sm flex items-center gap-2 ${
                order.mode === "live_stellar"
                  ? "text-[#34D399]"
                  : "text-[#F59E0B]"
              }`}
            >
              {order.mode === "live_stellar" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              {order.mode === "live_stellar"
                ? order.direction === "onramp"
                  ? "Live NGN Bank Transfer Instructions"
                  : "Live Stellar USDC Cash-Out Ready"
                : "Preview Only — No Real Bank Account / No Real Funds"}
            </div>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/[0.06] text-[#F3F7F5]">
              {order.status}
            </span>
          </div>

          <div className="rounded-xl bg-[#0B1210] border border-white/[0.08] p-3.5 space-y-2 font-mono">
            <div className="flex justify-between gap-2">
              <span className="text-[#9FB3AA]">Order ID</span>
              <span className="text-[#F3F7F5] break-all">{order.id}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9FB3AA]">Naira (NGN)</span>
              <span className="text-[#F3F7F5] font-bold">
                {formatNgn(order.fiatAmount)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9FB3AA]">Stellar USDC</span>
              <span className="text-[#34D399] font-bold">
                {formatUsd(order.tokenAmount)} USDC
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9FB3AA]">Applied Rate</span>
              <span className="text-[#F3F7F5]">
                {formatNgn(order.rate)} / $1
              </span>
            </div>

            {order.direction === "onramp" ? (
              <>
                <div className="pt-2 border-t border-white/[0.06] flex justify-between gap-2">
                  <span className="text-[#9FB3AA]">Bank</span>
                  <span className="text-[#F3F7F5] text-right">
                    {order.bankName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9FB3AA]">Account Number</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[#F59E0B] font-bold">
                      {order.accountNumber}
                    </span>
                    {order.mode === "live_stellar" && order.accountNumber && (
                      <button
                        type="button"
                        onClick={() => copyText("acct", order.accountNumber!)}
                        className="text-[#34D399] cursor-pointer"
                        title="Copy account number"
                      >
                        {copiedKey === "acct" ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#9FB3AA]">Account Name</span>
                  <span className="text-[#F3F7F5] text-right">
                    {order.accountName}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#9FB3AA]">Deliver to Stellar</span>
                  <span className="text-[#34D399]">
                    {shortenStellar(order.recipientStellar, 6)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="pt-2 border-t border-white/[0.06] flex justify-between gap-2">
                  <span className="text-[#9FB3AA]">Payout Bank</span>
                  <span className="text-[#F3F7F5] text-right">
                    {order.payoutBankName} ({order.payoutAccountNumber})
                  </span>
                </div>
                {order.payoutAccountName && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#9FB3AA]">Account Holder</span>
                    <span className="text-[#34D399] text-right">
                      {order.payoutAccountName}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9FB3AA]">Send USDC To</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[#F59E0B] truncate">
                      {order.depositAddress}
                    </span>
                    {order.mode === "live_stellar" && order.depositAddress && (
                      <button
                        type="button"
                        onClick={() => copyText("dep", order.depositAddress!)}
                        className="text-[#34D399] cursor-pointer shrink-0"
                        title="Copy deposit address"
                      >
                        {copiedKey === "dep" ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {order.note && (
            <p className="text-xs text-[#9FB3AA] leading-relaxed">
              {order.note}
            </p>
          )}

          {order.mode === "live_stellar" && (
            <button
              type="button"
              disabled={checkingStatus}
              onClick={refreshOrderStatus}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-[#34D399] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingStatus ? "animate-spin" : ""}`}
              />
              {checkingStatus ? "Checking Paj Cash..." : "Refresh Order Status"}
            </button>
          )}
        </div>
      )}

      {/* Operator Setup Disclosure */}
      <details className="pt-2 border-t border-white/[0.08] group">
        <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
          <span className="mono-label">
            Advanced / Enable Live Production Paj Cash Orders (Worker Secrets)
          </span>
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-3 space-y-2 text-xs text-[#9FB3AA] leading-relaxed">
          <p>
            Set these Cloudflare Worker secrets (never commit keys to git) to
            switch this panel from preview mode to live NGN production orders
            immediately:
          </p>
          <pre className="rounded-xl bg-[#050908] border border-white/[0.08] p-3 font-mono text-[11px] text-[#34D399] overflow-x-auto">
{`npx wrangler secret put PAJ_API_KEY --name ngpay-orbit
npx wrangler secret put PAJ_WEBHOOK_SECRET --name ngpay-orbit
# Optional overrides if Paj provides a custom Stellar chain/mint:
# PAJ_STELLAR_CHAIN=STELLAR
# PAJ_STELLAR_USDC_MINT=CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75
# PAJ_FORCE_STELLAR=true`}
          </pre>
          <p>
            Verified webhook URL:{" "}
            <code className="font-mono text-[#F3F7F5]">
              /api/paj/webhook
            </code>{" "}
            (validates <span className="font-mono">X-PAJ-Signature</span> HMAC-SHA256).
          </p>
        </div>
      </details>

      {/* Mandatory Pre-Execution Confirmation Modal */}
      <ConfirmActionModal
        open={confirmOpen}
        title={
          tab === "onramp"
            ? snap?.canExecuteLiveOrders
              ? "Confirm NGN On-Ramp Order"
              : "Confirm NGN On-Ramp Preview"
            : snap?.canExecuteLiveOrders
            ? "Confirm Nigerian Bank Cash-Out"
            : "Confirm Bank Cash-Out Preview"
        }
        subtitle="Powered by Paj Cash v2 · Review rate & destination before continuing"
        recipientAddress={
          tab === "onramp" ? recipientStellar.trim() : undefined
        }
        recipientLabel={
          tab === "onramp"
            ? `Deliver Stellar USDC to ${shortenStellar(recipientStellar.trim(), 6)} — correct?`
            : undefined
        }
        amountFiat={
          tab === "onramp" ? formatNgn(ngnVal) : formatNgn(estNgnPayout)
        }
        amountCrypto={
          tab === "onramp"
            ? `≈ ${formatUsd(estUsdcReceive)} USDC`
            : `${formatUsd(usdcVal)} USDC`
        }
        feeFiat="$0 ngPAY fee"
        feeCrypto="Paj rate includes partner spread"
        totalFiat={
          tab === "onramp" ? formatNgn(ngnVal) : formatNgn(estNgnPayout)
        }
        totalCrypto={
          tab === "onramp"
            ? `Receive ≈ ${formatUsd(estUsdcReceive)} USDC`
            : `Send ${formatUsd(usdcVal)} USDC`
        }
        extraRows={
          tab === "onramp"
            ? [
                {
                  label: "Applied Rate",
                  value: `${formatNgn(onRampRate)} / $1 USDC`,
                  mono: true,
                  accent: "emerald",
                },
                {
                  label: "Order Mode",
                  value: snap?.canExecuteLiveOrders
                    ? "LIVE Paj Cash NUBAN"
                    : "Preview Only (no real transfer)",
                  accent: snap?.canExecuteLiveOrders ? "emerald" : "amber",
                },
              ]
            : [
                {
                  label: "Nigerian Bank Account",
                  value: `${selectedBank?.name || bankCode}`,
                  subvalue: `NUBAN ${nubanClean} — verify digits`,
                  mono: true,
                },
                {
                  label: "Applied Rate",
                  value: `${formatNgn(offRampRate)} / $1 USDC`,
                  mono: true,
                  accent: "amber",
                },
                {
                  label: "Order Mode",
                  value: snap?.canExecuteLiveOrders
                    ? "LIVE Paj Cash NIBSS Payout"
                    : "Preview Only (no real transfer)",
                  accent: snap?.canExecuteLiveOrders ? "emerald" : "amber",
                },
              ]
        }
        confirmLabel={
          snap?.canExecuteLiveOrders
            ? tab === "onramp"
              ? "Generate Bank Account"
              : "Create Cash-Out Order"
            : "Run Quote Preview"
        }
        busy={busy}
        onConfirm={handleConfirmedCreate}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}
