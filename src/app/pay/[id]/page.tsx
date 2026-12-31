"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  AlertTriangle,
  HelpCircle,
  ChevronDown,
  ShieldAlert,
  Clock,
  RefreshCw,
  Share2,
  Printer,
  Download,
  Compass,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { SplitBar } from "@/components/SplitBar";
import { ConfirmActionModal } from "@/components/ConfirmActionModal";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";
import { useCurrency, type FiatCurrency } from "@/components/CurrencyProvider";
import {
  formatFiatFirstFromXlm,
  formatNgn,
  formatUsd,
  fromStroops,
  shortenStellar,
} from "@/lib/format";
import { humanizeError, type HumanError } from "@/lib/human-errors";
import { STELLAR_CONFIG, stellarExpertContractUrl } from "@/lib/stellar-config";

interface LinkCheckoutData {
  routerContractId: string;
  muxedAddress: string;
  sep0007Uri: string;
  qrDataUrl: string;
  link: {
    id: string;
    owner: string;
    title: string;
    mode?: number | string;
    due_date?: string | null;
    target_amount: string;
    funded_amount: string;
    contributions: number;
    split_wallet_bps: number;
    split_yield_bps: number;
    split_spend_bps: number;
    active: boolean;
    asset?: string;
  };
}

function linkModeLabel(mode: number | string | undefined): string {
  if (mode === 0 || mode === "PayForMe") return "Family request";
  if (mode === 2 || mode === "GroupPool") return "Group collection";
  return "Payment for work";
}

export default function PayLinkCheckoutPage() {
  const params = useParams();
  const id = String(params?.id || "1001");
  const {
    publicKey,
    canSign,
    openWalletModal,
    createDemoWallet,
    executeContractCall,
  } = useStellarWallet();
  const { haptic } = useTelegram();
  const {
    currency,
    setCurrency,
    ngnPerUsd,
    xlmUsd,
    rateTtlSeconds,
    refreshRates,
    fiatToXlm,
    formatPrimaryFiat,
    formatSecondaryFiat,
  } = useCurrency();

  const [data, setData] = useState<LinkCheckoutData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<HumanError | null>(null);
  const [actionError, setActionError] = useState<HumanError | null>(null);

  // Primary fiat amount input (remembered currency USD or NGN)
  const [fiatInput, setFiatInput] = useState<string>("");
  const amountInitForRef = useRef<string | null>(null);

  const [showNoWalletGuide, setShowNoWalletGuide] = useState(false);
  const [confirmMode, setConfirmMode] = useState<"wallet" | "demo" | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    hash: string;
    explorerUrl: string;
    amountXlm: number;
    paidAt: string;
    split?: { to_wallet?: string; to_yield?: string; to_spend?: string };
  } | null>(null);

  const handleCurrencyChange = (next: FiatCurrency) => {
    if (next === currency) return;
    const currentNum = Number(fiatInput);
    if (Number.isFinite(currentNum) && currentNum > 0) {
      const converted =
        next === "NGN"
          ? Math.round(currentNum * ngnPerUsd)
          : Number((currentNum / ngnPerUsd).toFixed(2));
      setFiatInput(String(converted));
    } else {
      setFiatInput(next === "NGN" ? "5000" : "5");
    }
    setCurrency(next);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const linkRes = await fetch(
        `/api/router?linkId=${encodeURIComponent(id)}`,
      );
      const linkJson = await linkRes.json().catch(() => ({}));
      if (!linkRes.ok) {
        if (linkRes.status === 404 || linkJson?.code === "LINK_NOT_FOUND") {
          setLoadError({
            code: "LINK_NOT_FOUND",
            message: "We can't find this payment link.",
            nextStep:
              "Check you copied the whole link — one missing character breaks it — or ask the person who sent it to send it again.",
            actionLabel: "Go to ngPAY Orbit",
            actionHref: "/",
          });
        } else {
          setLoadError(
            humanizeError(
              linkJson?.error || "Could not load this payment link",
              {
                surface: "checkout",
                linkId: id,
              },
            ),
          );
        }
        setData(null);
      } else {
        setData(linkJson);
      }
    } catch (err) {
      setLoadError(humanizeError(err, { surface: "checkout", linkId: id }));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const copyText = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    haptic("light");
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const numericFiat = Number(fiatInput);
  const amountValid = Number.isFinite(numericFiat) && numericFiat > 0;
  const computedXlm = amountValid
    ? Math.max(0.1, Number(fiatToXlm(numericFiat, currency).toFixed(4)))
    : 0;
  const feeXlm = STELLAR_CONFIG.estimatedFeeXlm;
  const totalXlm = computedXlm + feeXlm;

  const amountFmt = formatFiatFirstFromXlm(
    computedXlm,
    { ngnPerUsd, xlmUsd },
    currency,
  );
  const feeFmt = formatFiatFirstFromXlm(
    feeXlm,
    { ngnPerUsd, xlmUsd },
    currency,
  );
  const totalFmt = formatFiatFirstFromXlm(
    totalXlm,
    { ngnPerUsd, xlmUsd },
    currency,
  );

  const executeConfirmedPayment = async () => {
    if (!confirmMode || !amountValid) return;
    setActionError(null);
    setReceipt(null);
    setBusy(true);
    try {
      if (confirmMode === "wallet") {
        const res = await executeContractCall({
          operation: "router_deposit_muxed",
          linkId: id,
          amountXlm: computedXlm,
        });
        setReceipt({
          hash: res.hash,
          explorerUrl: res.explorerUrl,
          amountXlm: computedXlm,
          paidAt: new Date().toLocaleString(),
          split: res.returnValue as {
            to_wallet?: string;
            to_yield?: string;
            to_spend?: string;
          },
        });
      } else {
        const res = await fetch("/api/router", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "demo_pay_link",
            linkId: id,
            amountXlm: computedXlm,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(
            json?.error ||
              "That payment did not go through. Nothing was taken — try again.",
          );
        }
        setReceipt({
          hash: json.tx.hash,
          explorerUrl: json.tx.explorerUrl,
          amountXlm: computedXlm,
          paidAt: new Date().toLocaleString(),
          split: json.split,
        });
      }
      setConfirmMode(null);
      haptic("success");
      await loadData();
    } catch (err) {
      setConfirmMode(null);
      setActionError(humanizeError(err, { surface: "checkout", linkId: id }));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const downloadReceipt = () => {
    if (!receipt || !data?.link) return;
    const paidFmt = formatFiatFirstFromXlm(
      receipt.amountXlm,
      { ngnPerUsd, xlmUsd },
      currency,
    );
    const lines = [
      "ngPAY Orbit — Payment Receipt",
      STELLAR_CONFIG.isTestnet
        ? "Environment: Stellar Testnet Demo (NO REAL FUNDS MOVED)"
        : "Environment: Stellar Mainnet",
      `Date: ${receipt.paidAt}`,
      `Payment link: #${data.link.id} — ${data.link.title}`,
      `Recipient: ${data.link.owner}`,
      `Amount Paid: ${paidFmt.primaryFiat} (${paidFmt.secondaryFiat} / ${paidFmt.xlmText})`,
      `Network Fee: ~${feeXlm} XLM`,
      `Pockets: ${data.link.split_wallet_bps / 100}% Spend / ${data.link.split_yield_bps / 100}% Save / ${data.link.split_spend_bps / 100}% Send home`,
      `Transaction Hash: ${receipt.hash}`,
      `See proof on the public record: ${receipt.explorerUrl}`,
    ].join("\n");
    const blob = new Blob([lines], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ngpay-orbit-receipt-${data.link.id}-${receipt.hash.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const shareReceipt = async () => {
    if (!receipt || !data?.link) return;
    const paidFmt = formatFiatFirstFromXlm(
      receipt.amountXlm,
      { ngnPerUsd, xlmUsd },
      currency,
    );
    const summary = `Paid ${paidFmt.primaryFiat} for "${data.link.title}"${STELLAR_CONFIG.isTestnet ? " (practice money — no real funds moved)" : ""}. Proof: ${receipt.explorerUrl}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `Receipt — ${data.link.title}`,
          text: summary,
          url: receipt.explorerUrl,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    copyText("receipt-share", summary);
  };

  const link = data?.link;
  const targetXlm = link ? fromStroops(link.target_amount) : 0;
  const fundedXlm = link ? fromStroops(link.funded_amount) : 0;
  const pct = targetXlm > 0 ? Math.min(100, (fundedXlm / targetXlm) * 100) : 0;
  const assetKind: "USDC" | "XLM" | null = !link?.asset
    ? null
    : link.asset === STELLAR_CONFIG.assets.usdcSac
      ? "USDC"
      : link.asset === STELLAR_CONFIG.assets.xlmSac
        ? "XLM"
        : null;
  const remainingUnits = Math.max(0, targetXlm - fundedXlm);
  const fullyPaid = targetXlm > 0 && fundedXlm >= targetXlm;
  const partlyPaid = fundedXlm > 0 && !fullyPaid;
  // Fiat value of the remaining goal, in the payer's chosen currency.
  const remainingFiat =
    assetKind === "USDC"
      ? currency === "NGN"
        ? remainingUnits * ngnPerUsd
        : remainingUnits
      : currency === "NGN"
        ? remainingUnits * xlmUsd * ngnPerUsd
        : remainingUnits * xlmUsd;
  const payInFull = () => {
    if (remainingFiat > 0) {
      setFiatInput(
        currency === "NGN"
          ? String(Math.round(remainingFiat))
          : remainingFiat.toFixed(2),
      );
    }
  };
  const presets = currency === "NGN" ? [2500, 10000, 50000] : [2, 10, 25];

  // Default the amount to what's left of the goal, once per link.
  useEffect(() => {
    if (!link || amountInitForRef.current === link.id) return;
    amountInitForRef.current = link.id;
    if (remainingFiat > 0) {
      setFiatInput(
        currency === "NGN"
          ? String(Math.round(remainingFiat))
          : remainingFiat.toFixed(2),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.id]);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[#9FB3AA] hover:text-[#34D399]"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> ngPAY Orbit
        </Link>
        <Link href="/about" className="text-[#9FB3AA] hover:text-[#34D399]">
          How this works
        </Link>
      </div>

      {/* Loading Skeleton so first paint never looks empty/broken */}
      {loading && (
        <div
          className="orbit-card rounded-3xl p-6 sm:p-8 space-y-5 animate-pulse"
          aria-label="Loading this payment link"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/[0.08]" />
            <div className="space-y-2 flex-1">
              <div className="h-3 w-32 rounded bg-white/[0.08]" />
              <div className="h-7 w-56 rounded bg-white/[0.08]" />
            </div>
          </div>
          <div className="h-20 rounded-2xl bg-white/[0.06]" />
          <div className="h-36 rounded-2xl bg-white/[0.06]" />
          <div className="h-12 rounded-xl bg-white/[0.08]" />
        </div>
      )}

      {/* Human Not-Found / Load Error Card (Zero raw HostError / Contract #3) */}
      {!loading && loadError && (
        <div className="orbit-card rounded-3xl p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#F87171]/15 text-[#F87171] flex items-center justify-center shrink-0">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <div className="mono-label text-[#F59E0B]">
                Payment link #{id}
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#F3F7F5]">
                {loadError.message}
              </h1>
              <p className="text-sm text-[#9FB3AA] leading-relaxed">
                {loadError.nextStep}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/"
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-sm inline-flex items-center gap-2 transition"
            >
              <Compass className="w-4 h-4" />
              Go to ngPAY Orbit home
            </Link>
            <Link
              href="/pay/1001"
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#050908] hover:bg-white/[0.06] border border-white/[0.12] text-[#F3F7F5] font-semibold text-sm inline-flex items-center gap-2 transition"
            >
              Try a sample payment instead
            </Link>
            <button
              type="button"
              onClick={loadData}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#050908] hover:bg-white/[0.06] border border-white/[0.1] text-[#9FB3AA] hover:text-[#F3F7F5] text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Main Checkout Card */}
      {!loading && data && link && (
        <div className="orbit-card rounded-3xl p-5 sm:p-8 space-y-6">
          {/* Merchant / Recipient Identity Block */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <BrandMark className="w-10 h-10 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="mono-label text-[#34D399]">
                    You&apos;re paying · {linkModeLabel(link.mode)}
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-[#F3F7F5] mt-0.5 break-words">
                    {link.title}
                  </h1>
                  <p className="text-sm text-[#9FB3AA] mt-1">
                    Pick an amount, check it, tap pay — done. You will get proof
                    you can share.
                  </p>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full font-mono text-xs font-bold shrink-0 ${
                  link.active
                    ? "bg-[#10B981]/15 text-[#34D399]"
                    : "bg-[#F87171]/15 text-[#F87171]"
                }`}
              >
                {link.active ? "Accepting payments" : "Paused"}
              </span>
            </div>

            {/* Recipient verification honesty block */}
            <div className="rounded-2xl bg-[#050908]/85 border border-white/[0.08] p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#9FB3AA] font-medium">
                  Who you&apos;re paying
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F59E0B]/12 border border-[#F59E0B]/30 text-[#F59E0B] font-mono text-[11px]">
                  <ShieldAlert className="w-3 h-3" />
                  We haven&apos;t verified this person
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 bg-[#0B1210] border border-white/[0.06] rounded-xl px-3 py-2 font-mono">
                <span
                  className="text-[#F3F7F5] truncate text-xs"
                  title={link.owner}
                >
                  {shortenStellar(link.owner, 7)}
                </span>
                <button
                  type="button"
                  onClick={() => copyText("owner", link.owner)}
                  className="inline-flex items-center gap-1 text-[#34D399] hover:text-[#10B981] text-xs font-semibold cursor-pointer shrink-0"
                >
                  {copiedKey === "owner" ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy address
                    </>
                  )}
                </button>
              </div>

              <p className="text-[#9FB3AA] leading-relaxed">
                Anyone can make a link like this, so before you pay, make sure
                it really came from the person you expect. If you are unsure,
                ask them to confirm the address above — it takes ten seconds and
                keeps you safe.
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[#9FB3AA]">
                <span className="font-mono">
                  {link.contributions} payment
                  {link.contributions === 1 ? "" : "s"} received so far
                </span>
                {assetKind && (
                  <span className="px-2 py-0.5 rounded bg-[#10B981]/15 text-[#34D399] font-mono font-bold">
                    {assetKind === "USDC"
                      ? "Priced in Dollars (USDC)"
                      : "Priced in Stellar (XLM) practice tokens"}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Goal Progress (Fiat-First + XLM underneath) */}
          <div className="space-y-2">
            <div className="flex flex-wrap justify-between gap-2 text-xs font-mono">
              <div>
                <span className="text-[#34D399] font-bold">
                  {assetKind === "USDC"
                    ? `${formatUsd(fundedXlm)} received so far`
                    : `${formatPrimaryFiat(fundedXlm)} received so far`}
                </span>
                <span className="text-[#9FB3AA] ml-1.5">
                  ({fundedXlm.toFixed(assetKind === "USDC" ? 2 : 1)}{" "}
                  {assetKind ?? "units"})
                </span>
              </div>
              <div className="text-[#9FB3AA]">
                Goal{" "}
                {assetKind === "USDC"
                  ? formatUsd(targetXlm)
                  : formatPrimaryFiat(targetXlm)}{" "}
                ({targetXlm.toFixed(assetKind === "USDC" ? 2 : 0)}{" "}
                {assetKind ?? "units"} · {pct.toFixed(0)}%)
              </div>
            </div>
            <div className="h-2.5 rounded-full bg-[#050908] overflow-hidden border border-white/[0.08]">
              <div
                className="h-full bg-[#10B981] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            {fullyPaid ? (
              <p className="text-xs text-[#34D399] leading-relaxed">
                <strong>All paid up — the goal is reached.</strong> You do not
                need to pay more. If you meant to add extra, you still can; it
                sorts into the same pockets.
              </p>
            ) : partlyPaid ? (
              <p className="text-xs text-[#9FB3AA] leading-relaxed">
                <strong className="text-[#F3F7F5]">Partly paid.</strong> About{" "}
                {remainingUnits.toFixed(assetKind === "USDC" ? 2 : 1)}{" "}
                {assetKind === "USDC"
                  ? "dollars (USDC)"
                  : assetKind === "XLM"
                    ? "Stellar (XLM)"
                    : "units"}{" "}
                left to reach the goal. Pay some or all of it — whatever suits
                you; the link stays open.
              </p>
            ) : (
              <p className="text-xs text-[#9FB3AA] leading-relaxed">
                Nobody has paid yet — you could be first. The goal is not a
                fixed price: pay any amount, in parts if you like.
              </p>
            )}
          </div>

          {/* Asset honesty: human checkout deposits test XLM, never faked USDC */}
          {assetKind === "USDC" ? (
            <div className="rounded-2xl bg-[#F59E0B]/12 border border-[#F59E0B]/40 px-4 py-3 text-xs text-[#F3F7F5] space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <strong className="text-[#F59E0B]">
                    This link is priced in dollars (USDC) — but paying here uses
                    practice money.
                  </strong>{" "}
                  On this page you pay with free practice Stellar tokens, not
                  real dollars, so you can try the flow safely.
                </div>
              </div>
              <details className="pl-6 group">
                <summary className="list-none cursor-pointer inline-flex items-center gap-1 text-[#34D399] font-semibold">
                  Paying real dollars from software or an AI agent?
                  <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                </summary>
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <code className="font-mono text-[11px] bg-[#050908] border border-white/[0.1] rounded-lg px-2.5 py-1.5 break-all">
                    /api/x402/pay/{link.id}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        "x402",
                        `${window.location.origin}/api/x402/pay/${link.id}`,
                      )
                    }
                    className="inline-flex items-center gap-1 text-[#34D399] font-semibold cursor-pointer"
                  >
                    {copiedKey === "x402" ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === "x402" ? "Copied" : "Copy endpoint"}
                  </button>
                </div>
              </details>
            </div>
          ) : assetKind === null ? (
            <p className="text-xs text-[#9FB3AA] leading-relaxed">
              Heads-up: we could not confirm which currency this link was made
              for, so amounts below are shown in practice Stellar tokens — that
              is what paying here uses.
            </p>
          ) : null}

          {/* Action error (humanized) */}
          {actionError && (
            <div
              role="alert"
              aria-live="polite"
              className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-4 text-xs text-[#F87171] space-y-1.5"
            >
              <div className="flex items-start gap-2 font-bold">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{actionError.message}</span>
              </div>
              <p className="text-[#F3F7F5]/85 pl-6">{actionError.nextStep}</p>
            </div>
          )}

          {/* Fiat-First Payment Amount + Rate + Fee + Total */}
          <div className="rounded-2xl bg-[#050908]/85 border border-white/[0.08] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="checkout-fiat-amount"
                className="text-xs font-semibold text-[#F3F7F5]"
              >
                How much do you want to pay?
              </label>
              <div className="inline-flex rounded-lg bg-[#0B1210] border border-white/[0.1] p-0.5 font-mono text-xs">
                {(["USD", "NGN"] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => handleCurrencyChange(cur)}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      currency === cur
                        ? "bg-[#10B981] text-[#050908]"
                        : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                    }`}
                  >
                    {cur === "NGN" ? "₦ NGN" : "$ USD"}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[170px]">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-[#9FB3AA]">
                  {currency === "NGN" ? "₦" : "$"}
                </span>
                <input
                  id="checkout-fiat-amount"
                  type="number"
                  min={currency === "NGN" ? 100 : 0.25}
                  step="any"
                  value={fiatInput}
                  onChange={(e) => setFiatInput(e.target.value)}
                  placeholder={currency === "NGN" ? "5000" : "5.00"}
                  className="w-full min-h-[48px] pl-8 pr-4 py-2.5 rounded-xl bg-[#0B1210] border border-white/[0.14] font-mono text-lg font-bold text-[#F3F7F5] outline-none focus:border-[#10B981]"
                />
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {!fullyPaid && remainingFiat > 0 && (
                  <button
                    type="button"
                    onClick={payInFull}
                    className="px-3 py-2 min-h-[40px] rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 font-mono text-xs font-bold text-[#34D399] cursor-pointer"
                  >
                    Pay what&apos;s left (
                    {currency === "NGN"
                      ? formatNgn(Math.round(remainingFiat))
                      : formatUsd(remainingFiat)}
                    )
                  </button>
                )}
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setFiatInput(String(p))}
                    className="px-3 py-2 min-h-[40px] rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.1] font-mono text-xs text-[#F3F7F5] cursor-pointer"
                  >
                    {currency === "NGN" ? formatNgn(p) : formatUsd(p, 0)}
                  </button>
                ))}
              </div>
            </div>

            {/* Equivalent, Rate Expiry, Fee & Total Breakdown */}
            <div className="rounded-xl bg-[#0B1210] border border-white/[0.06] p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9FB3AA]">That is about</span>
                <span className="font-mono text-[#F3F7F5]">
                  {amountValid
                    ? `${amountFmt.secondaryFiat} · ≈ ${amountFmt.xlmText}`
                    : "Type an amount above and we will convert it"}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#9FB3AA] inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-[#F59E0B]" />
                  Exchange rate we are using (updates in {rateTtlSeconds}s)
                </span>
                <div className="flex items-center gap-2 font-mono text-[#F3F7F5]">
                  <span>
                    1 XLM = {formatUsd(xlmUsd, 4)} ·{" "}
                    {formatNgn(xlmUsd * ngnPerUsd)}
                  </span>
                  <button
                    type="button"
                    onClick={refreshRates}
                    title="Update the exchange rate now"
                    className="text-[#34D399] hover:text-[#10B981] cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <p className="text-[#9FB3AA] leading-relaxed">
                We check the rate against two independent sources — if they
                disagree, we pause rather than guess with your money. The rate
                can move a little before you confirm, so the next screen always
                shows the exact total you are approving. Nothing is taken until
                you say yes there.
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9FB3AA]">Fee</span>
                <span className="font-mono text-[#F3F7F5]">
                  {feeFmt.primaryFiat} tiny network fee · ngPAY charges $0
                </span>
              </div>

              <div className="pt-2 border-t border-white/[0.08] flex items-baseline justify-between gap-2">
                <span className="font-bold text-[#F3F7F5]">
                  Total you will pay
                </span>
                <div className="text-right font-mono">
                  <div className="font-extrabold text-sm text-[#34D399]">
                    {amountValid
                      ? `${totalFmt.primaryFiat} (${totalFmt.secondaryFiat})`
                      : "—"}
                  </div>
                  <div className="text-[11px] text-[#9FB3AA]">
                    {amountValid ? `≈ ${totalFmt.xlmText}` : ""}
                  </div>
                </div>
              </div>
            </div>

            {/* Plain-English Split Bar showing where money goes */}
            <div className="pt-1 space-y-2">
              <div className="text-xs text-[#9FB3AA]">
                When it lands, it sorts itself into their pockets:
              </div>
              <SplitBar
                walletPct={link.split_wallet_bps / 100}
                yieldPct={link.split_yield_bps / 100}
                spendPct={link.split_spend_bps / 100}
                amounts={
                  amountValid
                    ? {
                        wallet: `${formatPrimaryFiat(computedXlm * (link.split_wallet_bps / 10000))} · ${formatSecondaryFiat(computedXlm * (link.split_wallet_bps / 10000))}`,
                        yield: `${formatPrimaryFiat(computedXlm * (link.split_yield_bps / 10000))} · ${formatSecondaryFiat(computedXlm * (link.split_yield_bps / 10000))}`,
                        spend: `${formatPrimaryFiat(computedXlm * (link.split_spend_bps / 10000))} · ${formatSecondaryFiat(computedXlm * (link.split_spend_bps / 10000))}`,
                      }
                    : undefined
                }
              />
              <p className="text-xs text-[#9FB3AA]">
                You pay once; they receive it already divided — everyday
                spending money, savings put aside, and money for home.
              </p>
            </div>
          </div>

          {/* Strongest Testnet Clarity Callout Adjacent to Pay Button */}
          {STELLAR_CONFIG.isTestnet && (
            <div className="rounded-2xl bg-[#F59E0B]/12 border border-[#F59E0B]/40 px-4 py-3 text-xs text-[#F3F7F5] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <div>
                <strong className="text-[#F59E0B]">
                  Practice money — no real money moves.
                </strong>{" "}
                You are paying with free practice tokens, not real naira or
                dollars, so feel free to try it.
              </div>
            </div>
          )}

          <ol className="flex flex-wrap gap-2 text-xs font-semibold text-[#9FB3AA]">
            {[
              "1 · Check the amount",
              "2 · Approve in your wallet",
              "3 · They get it, sorted — you get proof",
            ].map((step) => (
              <li
                key={step}
                className="px-3 py-1.5 rounded-full bg-[#050908] border border-white/[0.1] text-[#F3F7F5]"
              >
                {step}
              </li>
            ))}
          </ol>

          {/* Pay Actions — Disabled button always explains itself inline with immediate Connect Wallet path */}
          <div className="space-y-3">
            {canSign ? (
              <button
                type="button"
                disabled={busy || !amountValid || !link.active}
                onClick={() => setConfirmMode("wallet")}
                className="w-full min-h-[50px] py-3.5 px-5 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Wallet className="w-4 h-4" />
                {busy
                  ? "Paying…"
                  : !link.active
                    ? "This link is paused — ask the sender"
                    : amountValid
                      ? `Check & pay ${amountFmt.primaryFiat}`
                      : "Type an amount above to pay"}
              </button>
            ) : (
              <div className="rounded-2xl bg-[#050908]/90 border border-white/[0.1] p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-[#F3F7F5]">
                      You will need a wallet to pay — about 30 seconds
                    </div>
                    <p className="text-xs text-[#9FB3AA]">
                      No wallet yet? Start free with practice money. You will
                      always see the total and who you are paying before
                      anything is taken.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openWalletModal}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 transition"
                  >
                    <Wallet className="w-4 h-4" />
                    Get started
                  </button>
                </div>

                {/* Disabled pay button kept visible with inline explanation */}
                <button
                  type="button"
                  disabled
                  className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-white/[0.06] text-[#9FB3AA] font-bold text-xs sm:text-sm cursor-not-allowed"
                >
                  Pay {amountValid ? amountFmt.primaryFiat : ""} — get started
                  above first
                </button>
              </div>
            )}

            {!canSign && STELLAR_CONFIG.isTestnet && (
              <button
                type="button"
                disabled={busy || !amountValid || !link.active}
                onClick={() => setConfirmMode("demo")}
                className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-[#F59E0B]/40 disabled:opacity-45 text-[#F3F7F5] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Play className="w-4 h-4 text-[#F59E0B]" />
                Try it with practice money first — no wallet needed
              </button>
            )}

            {/* "I don't have a Stellar wallet" 2-minute guide right on Checkout */}
            {!canSign && (
              <div className="rounded-2xl bg-[#050908]/80 border border-white/[0.08] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowNoWalletGuide((v) => !v)}
                  className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-[#F3F7F5] hover:bg-white/[0.03] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-[#F59E0B]" />I
                    don&apos;t have a wallet — what do I do?
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#9FB3AA] transition-transform ${
                      showNoWalletGuide ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {showNoWalletGuide && (
                  <div className="px-4 pb-4 pt-2 border-t border-white/[0.06] space-y-3 text-xs text-[#9FB3AA] leading-relaxed">
                    <ol className="list-decimal pl-4 space-y-1.5 text-[#F3F7F5]/90">
                      <li>
                        <strong>Try right now, free:</strong> Start a practice
                        wallet below (it comes with ≈ {formatPrimaryFiat(10000)}{" "}
                        in play tokens).{" "}
                        <span className="text-[#F59E0B]">
                          Practice only: it lives in this browser session —
                          never put real money in it.
                        </span>
                      </li>
                      <li>
                        <strong>Or get your own wallet in 2 minutes:</strong>{" "}
                        Install{" "}
                        <a
                          href="https://www.freighter.app/"
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#38BDF8] hover:underline"
                        >
                          Freighter
                        </a>{" "}
                        or open{" "}
                        <a
                          href="https://albedo.link/"
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#38BDF8] hover:underline"
                        >
                          Albedo
                        </a>{" "}
                        (no install needed), switch to{" "}
                        <span className="font-mono text-[#F3F7F5]">
                          Testnet
                        </span>
                        , then come back and tap <strong>Get started</strong>.
                      </li>
                    </ol>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {STELLAR_CONFIG.isTestnet && (
                        <button
                          type="button"
                          onClick={createDemoWallet}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-[#34D399] font-bold text-xs cursor-pointer"
                        >
                          Start with practice money — free
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Secondary quick test option when connected on Testnet */}
            {canSign && STELLAR_CONFIG.isTestnet && (
              <button
                type="button"
                disabled={busy || !amountValid || !link.active}
                onClick={() => setConfirmMode("demo")}
                className="w-full min-h-[42px] py-2.5 px-4 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.1] disabled:opacity-45 text-[#9FB3AA] hover:text-[#F3F7F5] font-medium text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
              >
                <Play className="w-3.5 h-3.5 text-[#F59E0B]" />
                Or try a practice payment instead
              </button>
            )}
          </div>

          {/* Post-Payment Receipt Card (Share + Download + Print + Explorer) */}
          {receipt && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/40 p-5 space-y-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-sm text-[#34D399]">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  Paid — thank you!
                </div>
                <span className="font-mono text-[11px] text-[#9FB3AA]">
                  {receipt.paidAt}
                </span>
              </div>

              <p className="text-[#9FB3AA] leading-relaxed">
                Your payment landed and sorted itself into their Spend, Save and
                Send-home pockets.{" "}
                {STELLAR_CONFIG.isTestnet
                  ? "This was practice money, so no real funds moved. "
                  : ""}
                Keep the proof below — anyone can check it, so you never have to
                argue about whether you paid.
              </p>
              <div className="rounded-xl bg-[#050908]/85 border border-white/[0.08] p-3.5 space-y-1.5 font-mono">
                <div className="flex justify-between gap-2">
                  <span className="text-[#9FB3AA]">Amount you paid</span>
                  <span className="text-[#F3F7F5] font-bold">
                    {formatPrimaryFiat(receipt.amountXlm)} (
                    {formatSecondaryFiat(receipt.amountXlm)} ·{" "}
                    {receipt.amountXlm.toFixed(2)} XLM)
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#9FB3AA]">Who you paid</span>
                  <span className="text-[#F3F7F5]">
                    {shortenStellar(link.owner, 6)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#9FB3AA]">Proof code</span>
                  <span className="text-[#34D399]">
                    {shortenStellar(receipt.hash, 6)}
                  </span>
                </div>
              </div>

              {receipt.split && (
                <SplitBar
                  compact
                  walletPct={link.split_wallet_bps / 100}
                  yieldPct={link.split_yield_bps / 100}
                  spendPct={link.split_spend_bps / 100}
                  amounts={{
                    wallet: `${formatPrimaryFiat(
                      fromStroops(receipt.split.to_wallet || "0"),
                    )} (${fromStroops(receipt.split.to_wallet || "0").toFixed(1)} XLM)`,
                    yield: `${formatPrimaryFiat(
                      fromStroops(receipt.split.to_yield || "0"),
                    )} (${fromStroops(receipt.split.to_yield || "0").toFixed(1)} XLM)`,
                    spend: `${formatPrimaryFiat(
                      fromStroops(receipt.split.to_spend || "0"),
                    )} (${fromStroops(receipt.split.to_spend || "0").toFixed(1)} XLM)`,
                  }}
                />
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href={receipt.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#10B981] text-[#050908] font-bold inline-flex items-center gap-1.5"
                >
                  See proof on the public record
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={shareReceipt}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-[#F3F7F5] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#34D399]" />
                  {copiedKey === "receipt-share"
                    ? "Copied — paste it anywhere"
                    : "Share proof"}
                </button>
                <button
                  type="button"
                  onClick={downloadReceipt}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-[#F3F7F5] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#34D399]" />
                  Download receipt
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-[#F3F7F5] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[#9FB3AA]" />
                  Print receipt
                </button>
              </div>
            </div>
          )}

          {/* Advanced / Verify on Ledger Disclosure (QR, W... Address, SEP-7 URI) */}
          <details className="rounded-2xl bg-[#050908]/75 border border-white/[0.08] p-4 group">
            <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
              <span className="mono-label">
                Details: QR code & payment address
              </span>
              <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4 grid sm:grid-cols-12 gap-4 items-center text-xs">
              <div className="sm:col-span-4 flex justify-center">
                <img
                  src={data.qrDataUrl}
                  alt="QR code to pay this link"
                  className="w-36 h-36 rounded-xl bg-white p-1.5"
                />
              </div>
              <div className="sm:col-span-8 space-y-3">
                <div className="space-y-1">
                  <div className="text-[#9FB3AA]">
                    This link&apos;s payment address (
                    <span className="font-mono">W...</span>) — only needed if
                    your wallet app asks for one:
                  </div>
                  <div className="flex items-center gap-2 bg-[#0B1210] border border-white/[0.1] rounded-xl p-2.5 font-mono">
                    <span className="break-all text-[#F59E0B] text-[11px]">
                      {data.muxedAddress}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("muxed", data.muxedAddress)}
                      className="text-[#34D399] shrink-0 cursor-pointer p-1"
                      title="Copy payment address"
                    >
                      {copiedKey === "muxed" ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText("sep7", data.sep0007Uri)}
                    className="px-3 py-1.5 rounded-lg bg-[#0B1210] border border-white/[0.1] text-[#F3F7F5] font-mono text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedKey === "sep7" ? (
                      <Check className="w-3.5 h-3.5 text-[#10B981]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#34D399]" />
                    )}
                    {copiedKey === "sep7" ? "Copied" : "Copy wallet-app link"}
                  </button>
                  <a
                    href={data.sep0007Uri}
                    className="px-3 py-1.5 rounded-lg bg-[#0B1210] border border-white/[0.1] text-[#34D399] font-mono text-[11px] hover:underline"
                  >
                    Open in my wallet app
                  </a>
                  <a
                    href={stellarExpertContractUrl(data.routerContractId)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg text-[#38BDF8] font-mono text-[11px] hover:underline inline-flex items-center gap-1"
                  >
                    Check the splitter on the public record
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          </details>
        </div>
      )}

      {/* Explicit Pre-Sign Confirmation Modal */}
      {link && (
        <ConfirmActionModal
          open={confirmMode !== null}
          title={
            confirmMode === "demo"
              ? "Check your practice payment"
              : "Check before you pay"
          }
          subtitle={link.title}
          recipientAddress={link.owner}
          recipientLabel={`Paying ${shortenStellar(link.owner, 6)} — is that who sent you this link?`}
          amountFiat={`${amountFmt.primaryFiat} (${amountFmt.secondaryFiat})`}
          amountCrypto={`≈ ${amountFmt.xlmText}`}
          feeFiat={feeFmt.primaryFiat}
          feeCrypto={feeFmt.xlmText}
          totalFiat={`${totalFmt.primaryFiat} (${totalFmt.secondaryFiat})`}
          totalCrypto={`≈ ${totalFmt.xlmText}`}
          extraRows={[
            {
              label: "It sorts into",
              value: `${link.split_wallet_bps / 100}% Spend · ${link.split_yield_bps / 100}% Save · ${link.split_spend_bps / 100}% Send home`,
              mono: true,
              accent: "emerald",
            },
            {
              label: "Paying from",
              value:
                confirmMode === "demo"
                  ? "Practice wallet (play money)"
                  : shortenStellar(publicKey || "", 6),
              mono: true,
            },
          ]}
          confirmLabel={
            confirmMode === "demo"
              ? "Yes, try the practice payment"
              : "Yes, pay now"
          }
          simulationParams={
            confirmMode === "wallet" && amountValid
              ? {
                  operation: "router_deposit_muxed",
                  linkId: id,
                  amountXlm: computedXlm,
                }
              : null
          }
          busy={busy}
          onConfirm={executeConfirmedPayment}
          onCancel={() => setConfirmMode(null)}
        />
      )}
    </div>
  );
}
