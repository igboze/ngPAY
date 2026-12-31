"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  Sparkles,
  Info,
  HelpCircle,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { ConfirmActionModal } from "@/components/ConfirmActionModal";
import {
  formatFiatFirstFromXlm,
  formatNgn,
  formatUsd,
  fromStroops,
  shortenStellar,
} from "@/lib/format";
import { humanizeError, type HumanError } from "@/lib/human-errors";
import { STELLAR_CONFIG, validateStellarAddress } from "@/lib/stellar-config";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";
import { useCurrency } from "@/components/CurrencyProvider";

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
  asset?: string;
}

/** Plain asset name from the on-chain asset address, or null if the API didn't say. */
function linkAssetLabel(asset: string | undefined): "USDC" | "XLM" | null {
  if (!asset) return null;
  if (asset === STELLAR_CONFIG.assets.usdcSac) return "USDC";
  if (asset === STELLAR_CONFIG.assets.xlmSac) return "XLM";
  return null;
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
  { label: "Mostly spend", w: 60, y: 25, s: 15 },
  { label: "Balanced", w: 50, y: 30, s: 20 },
  { label: "Save more", w: 30, y: 50, s: 20 },
];

export default function LinksPage() {
  const { publicKey, canSign, openWalletModal, executeContractCall } =
    useStellarWallet();
  const { haptic } = useTelegram();
  const {
    currency,
    setCurrency,
    ngnPerUsd,
    xlmUsd,
    fiatToXlm,
    formatPrimaryFiat,
    formatSecondaryFiat,
  } = useCurrency();

  const [routerId, setRouterId] = useState<string>("");
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [linksLoading, setLinksLoading] = useState(true);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [listFilter, setListFilter] = useState<"all" | "mine">("all");
  const errorRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<"create" | "simulate">("create");

  // Clean empty initial inputs — no demo pre-fills (explicit "Load example" populates sample data)
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<
    "PayForMe" | "FreelancerInvoice" | "GroupPool"
  >("FreelancerInvoice");
  const [targetFiat, setTargetFiat] = useState("");
  const [testPayFiat, setTestPayFiat] = useState("");
  const [walletPct, setWalletPct] = useState(60);
  const [savingsPct, setSavingsPct] = useState(25);
  const [spendPct, setSpendPct] = useState(15);
  const [linkAsset, setLinkAsset] = useState<"XLM" | "USDC">("USDC");
  // Leave blank by default -> routes safely to the connected user's own wallet (never hardcoded demo wallets!)
  const [savingsWallet, setSavingsWallet] = useState("");
  const [spendWallet, setSpendWallet] = useState("");

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<HumanError | null>(null);
  const [demoResult, setDemoResult] = useState<DemoResult | null>(null);
  const [walletTxResult, setWalletTxResult] = useState<{
    linkId: string;
    hash: string;
    explorerUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const [muxedIdInput, setMuxedIdInput] = useState("");
  const [encodedW, setEncodedW] = useState<{
    wAddress: string;
    qrDataUrl?: string;
  } | null>(null);
  const [decodeInput, setDecodeInput] = useState("");
  const [decodedResult, setDecodedResult] = useState<{
    contractId: string;
    muxedId: string;
  } | null>(null);

  const loadRouter = useCallback(
    async (filter: "all" | "mine" = "all") => {
      setLinksLoading(true);
      try {
        const qs =
          filter === "mine" && publicKey
            ? `?owner=${encodeURIComponent(publicKey)}`
            : "";
        const res = await fetch(`/api/router${qs}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || "Could not load links");
        if (data?.routerContractId) setRouterId(data.routerContractId);
        setLinks(Array.isArray(data?.links) ? data.links : []);
        setLinksError(null);
      } catch {
        setLinksError(
          "We could not load your links just now. Nothing is lost — your links are still there. Tap retry in a moment.",
        );
      } finally {
        setLinksLoading(false);
      }
    },
    [publicKey],
  );

  useEffect(() => {
    if (!publicKey && listFilter === "mine") setListFilter("all");
  }, [publicKey, listFilter]);

  useEffect(() => {
    loadRouter(listFilter);
  }, [loadRouter, listFilter]);

  // Bring form errors into view, right above the submit button.
  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error]);

  const copy = (k: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopied(k);
    haptic("light");
    setTimeout(() => setCopied(null), 1600);
  };

  const shareLink = async (linkId: string, linkTitle: string) => {
    const url = `${window.location.origin}/pay/${linkId}`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `Pay for ${linkTitle}`,
          text: `Here is my payment link for "${linkTitle}" — tap to pay:`,
          url,
        });
        return;
      } catch {
        // fallback to clipboard copy
      }
    }
    copy(`share-${linkId}`, url);
  };

  const loadExampleForm = () => {
    setError(null);
    setTitle("Design Retainer — April");
    setMode("FreelancerInvoice");
    if (tab === "create") {
      setTargetFiat(currency === "NGN" ? "150000" : "100");
    } else {
      setTestPayFiat(currency === "NGN" ? "5000" : "5");
    }
    setWalletPct(60);
    setSavingsPct(25);
    setSpendPct(15);
    setSavingsWallet("");
    setSpendWallet("");
  };

  const splitSum = walletPct + savingsPct + spendPct;
  const activeFiatStr = tab === "create" ? targetFiat : testPayFiat;
  const activeFiatNum = Number(activeFiatStr);
  const amountValid = Number.isFinite(activeFiatNum) && activeFiatNum > 0;
  const computedXlm = amountValid
    ? Math.max(1, Number(fiatToXlm(activeFiatNum, currency).toFixed(2)))
    : 0;
  const feeXlm = STELLAR_CONFIG.estimatedFeeXlm;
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

  // Live preview in both currencies, whichever one the user typed in.
  const previewUsd = amountValid
    ? currency === "USD"
      ? activeFiatNum
      : activeFiatNum / ngnPerUsd
    : 0;
  const previewNgn = amountValid
    ? currency === "NGN"
      ? activeFiatNum
      : activeFiatNum * ngnPerUsd
    : 0;
  const pocketPreview = (pct: number) =>
    `${formatUsd(previewUsd * (pct / 100))} · ${formatNgn(previewNgn * (pct / 100))}`;

  const effectiveSavingsAddr = savingsWallet.trim() || publicKey || "";
  const effectiveSpendAddr = spendWallet.trim() || publicKey || "";

  const savingsAddrErr = savingsWallet.trim()
    ? validateStellarAddress(savingsWallet, "Save pocket address")
    : null;
  const spendAddrErr = spendWallet.trim()
    ? validateStellarAddress(spendWallet, "Send-home pocket address")
    : null;

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWalletTxResult(null);
    setDemoResult(null);

    if (title.trim().length < 2) {
      setError({
        code: "INVALID_TITLE",
        message: "Give your link a name so whoever pays knows what it is for.",
        nextStep: "For example: 'Logo design for Ada' or 'Mum\'s groceries'.",
      });
      return;
    }
    if (!amountValid) {
      setError({
        code: "INVALID_AMOUNT",
        message: `How much are you hoping to get? Enter an amount in ${currency}.`,
        nextStep:
          "It just needs to be more than zero — people can pay in parts.",
      });
      return;
    }
    if (splitSum !== 100) {
      setError({
        code: "INVALID_SPLIT",
        message: "Your Spend, Save and Send-home pockets must add up to 100%.",
        nextStep: `They add up to ${splitSum}% right now. Nudge one pocket up or down — or tap a ready-made mix above.`,
      });
      return;
    }
    if (tab === "create") {
      if (savingsAddrErr) {
        setError({
          code: "INVALID_ADDRESS",
          message: savingsAddrErr,
          nextStep:
            "Check that Save address, or clear the box and the money will come to you instead.",
        });
        return;
      }
      if (spendAddrErr) {
        setError({
          code: "INVALID_ADDRESS",
          message: spendAddrErr,
          nextStep:
            "Check that Send-home address, or clear the box and the money will come to you instead.",
        });
        return;
      }
    }

    // Only ask for a wallet once the form itself is valid.
    if (tab === "create" && !canSign) {
      openWalletModal();
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmedExecute = async () => {
    setError(null);
    setBusy(true);
    try {
      if (tab === "create") {
        const res = await executeContractCall({
          operation: "router_register_link",
          mode,
          title: title.trim(),
          asset: linkAsset,
          targetXlm: computedXlm,
          targetAmount:
            linkAsset === "USDC"
              ? currency === "USD"
                ? activeFiatNum
                : Math.max(1, Number((computedXlm * xlmUsd).toFixed(2)))
              : computedXlm,
          splitWalletBps: walletPct * 100,
          splitYieldBps: savingsPct * 100,
          splitSpendBps: spendPct * 100,
          yieldVault: effectiveSavingsAddr,
          spendSink: effectiveSpendAddr,
        });
        setWalletTxResult({
          linkId: String(res.returnValue ?? ""),
          hash: res.hash,
          explorerUrl: res.explorerUrl,
        });
      } else {
        // Practice payments are capped at 25 test XLM server-side (demo cap).
        const cappedXlm = Math.min(25, Math.max(1, computedXlm));
        const res = await fetch("/api/router", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "demo_register_and_deposit",
            title: title.trim(),
            mode,
            depositXlm: cappedXlm,
            splitWalletBps: walletPct * 100,
            splitYieldBps: savingsPct * 100,
            splitSpendBps: spendPct * 100,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data?.error ||
              "That practice payment did not go through. Try again.",
          );
        }
        setDemoResult(data);
        setDecodeInput(data.muxedAddress);
      }
      setConfirmOpen(false);
      haptic("success");
      await loadRouter(listFilter);
    } catch (err) {
      setConfirmOpen(false);
      setError(humanizeError(err, { surface: "links" }));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleEncode = async () => {
    if (!routerId || !muxedIdInput.trim()) return;
    setError(null);
    const res = await fetch("/api/router", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "encode_muxed",
        contractId: routerId,
        muxedId: muxedIdInput.trim(),
      }),
    });
    const d = await res.json();
    if (res.ok) setEncodedW(d);
    else setError(humanizeError(d.error, { surface: "links" }));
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
    else setError(humanizeError(d.error, { surface: "links" }));
  };

  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <div className="mono-label text-[#34D399]">
          Get paid · Practice mode — no real money yet
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Get paid. Your money sorts itself.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Make one link and send it to whoever is paying you — a client, family,
          anyone. Every payment that lands is divided for you into three
          pockets: <strong className="text-[#F3F7F5]">Spend</strong> for
          everyday money, <strong className="text-[#F3F7F5]">Save</strong> to
          put aside, and <strong className="text-[#F3F7F5]">Send home</strong>{" "}
          for family.
        </p>
        <ol className="flex flex-wrap gap-2 pt-1 text-xs font-semibold text-[#9FB3AA]">
          {[
            "1 · Name it & set your goal",
            "2 · Choose your pockets",
            "3 · Share your link",
          ].map((step) => (
            <li
              key={step}
              className="px-3 py-1.5 rounded-full bg-[#0B1210] border border-white/[0.1] text-[#F3F7F5]"
            >
              {step}
            </li>
          ))}
        </ol>
      </div>

      {/* P0 #4: Upfront Wallet-Gate Signposting BEFORE the form */}
      {!canSign && tab === "create" && (
        <div className="rounded-2xl bg-[#0B1210] border border-[#10B981]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm">
            <Wallet className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#F3F7F5]">
                One last thing before your link goes live: connect your wallet —
                about 30 seconds.
              </strong>{" "}
              <span className="text-[#9FB3AA]">
                No wallet yet? Start free with practice money — no sign-up, no
                card.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={openWalletModal}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Get started free
          </button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Primary Link Creator */}
        <div className="lg:col-span-7 min-w-0 glass-panel rounded-2xl p-4 sm:p-6 space-y-5">
          {/* P1 #8: Clear primary vs secondary user-intent tabs */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 bg-[#050908] p-1 rounded-xl border border-white/[0.08] flex-1">
              <button
                type="button"
                onClick={() => {
                  setTab("create");
                  setError(null);
                }}
                className={`flex-1 min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  tab === "create"
                    ? "bg-[#10B981] text-[#050908]"
                    : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                Make my link
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("simulate");
                  setError(null);
                }}
                className={`flex-1 min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  tab === "simulate"
                    ? "bg-[#F59E0B] text-[#050908]"
                    : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                Try it with practice money
              </button>
            </div>

            <button
              type="button"
              onClick={loadExampleForm}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#050908] hover:bg-white/[0.06] border border-white/[0.12] text-xs font-semibold text-[#34D399] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Fill in an example for me
            </button>
          </div>

          {tab === "simulate" && (
            <p className="text-xs text-[#9FB3AA] bg-[#050908] border border-white/[0.08] rounded-xl p-3.5 leading-relaxed">
              Curious how it feels? Name a pretend payment below and watch it
              sort itself into Spend, Save and Send home — practice money only,
              no wallet needed.
            </p>
          )}

          <form onSubmit={handleRequestSubmit} className="space-y-5">
            <h2 className="text-sm font-extrabold text-[#F3F7F5]">
              Step 1 · What are you getting paid for?
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  Name your link
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  maxLength={60}
                  placeholder="e.g. Logo design for Ada"
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] text-sm text-[#F3F7F5] placeholder:text-[#9FB3AA]/55 outline-none focus:border-[#10B981]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                  Who is it for?
                </label>
                <select
                  value={mode}
                  onChange={(e) =>
                    setMode(
                      e.target.value as
                        "PayForMe" | "FreelancerInvoice" | "GroupPool",
                    )
                  }
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] text-sm text-[#F3F7F5] outline-none focus:border-[#10B981]"
                >
                  <option value="FreelancerInvoice">
                    Work I did — send a bill
                  </option>
                  <option value="PayForMe">
                    Family &amp; friends chipping in
                  </option>
                  <option value="GroupPool">Group collection</option>
                </select>
              </div>
            </div>

            {/* Fiat-First Amount Input */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[#9FB3AA]">
                  {tab === "create"
                    ? `How much are you hoping to get? (${currency})`
                    : `Pretend payment amount (${currency})`}
                </label>
                <div className="inline-flex rounded-lg bg-[#050908] border border-white/[0.1] p-0.5 font-mono text-[11px]">
                  {(["USD", "NGN"] as const).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setCurrency(cur)}
                      className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                        currency === cur
                          ? "bg-[#10B981] text-[#050908]"
                          : "text-[#9FB3AA]"
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-full sm:w-56">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-[#9FB3AA]">
                    {currency === "NGN" ? "₦" : "$"}
                  </span>
                  <input
                    type="number"
                    min={currency === "NGN" ? 200 : 0.5}
                    step="any"
                    value={activeFiatStr}
                    onChange={(e) =>
                      tab === "create"
                        ? setTargetFiat(e.target.value)
                        : setTestPayFiat(e.target.value)
                    }
                    placeholder={currency === "NGN" ? "e.g. 50000" : "e.g. 50"}
                    className="w-full min-h-[44px] pl-8 pr-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5] placeholder:text-[#9FB3AA]/55 outline-none focus:border-[#10B981]"
                  />
                </div>
                {tab === "create" && (
                  <p className="text-xs text-[#9FB3AA]">
                    This is a{" "}
                    <strong className="text-[#F3F7F5]">
                      goal, not a fixed price
                    </strong>
                    : people can pay any amount, in parts, even over the goal —
                    your link stays open either way.
                  </p>
                )}
                <div className="text-xs font-mono text-[#9FB3AA] break-words min-w-0">
                  {amountValid ? (
                    <>
                      ≈{" "}
                      <span className="text-[#F3F7F5]">
                        {amountFmt.secondaryFiat}
                      </span>{" "}
                      ·{" "}
                      <span className="text-[#F59E0B]">
                        {amountFmt.xlmText}
                      </span>
                    </>
                  ) : (
                    <span>
                      Type an amount and we will show it in dollars and naira
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Split Bar Editor */}
            {tab === "create" && (
              <div className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-2">
                <span className="mono-label text-[#F3F7F5]">
                  Step 2 · How will they pay you?
                </span>
                <div className="grid sm:grid-cols-2 gap-2">
                  {[
                    {
                      a: "USDC" as const,
                      title: "Dollars (USDC)",
                      body: "Pick this if clients pay you in dollars. Each payment still sorts itself into your three pockets.",
                    },
                    {
                      a: "XLM" as const,
                      title: "Stellar (XLM)",
                      body: "Pick this to try it out today — people pay with free practice tokens right from your link.",
                    },
                  ].map((opt) => (
                    <button
                      key={opt.a}
                      type="button"
                      onClick={() => setLinkAsset(opt.a)}
                      aria-pressed={linkAsset === opt.a}
                      className={`text-left px-3.5 py-3 rounded-xl border cursor-pointer transition ${
                        linkAsset === opt.a
                          ? "bg-[#10B981]/15 border-[#10B981]/40"
                          : "bg-[#0B1210] border-white/[0.08] hover:border-white/[0.2]"
                      }`}
                    >
                      <span className="block text-xs font-bold text-[#F3F7F5]">
                        {opt.title}
                      </span>
                      <span className="block text-xs text-[#9FB3AA] mt-1 leading-relaxed">
                        {opt.body}
                      </span>
                    </button>
                  ))}
                </div>
                {linkAsset === "USDC" && (
                  <details className="text-xs text-[#9FB3AA] leading-relaxed group">
                    <summary className="list-none cursor-pointer inline-flex items-center gap-1 text-[#34D399] font-semibold">
                      One thing to set up before dollars can land
                      <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                    </summary>
                    <p className="pt-1.5">
                      Each pocket&apos;s wallet has to say &ldquo;yes, I accept
                      dollars&rdquo; once before USDC can land in it (Stellar
                      calls this a trustline). The free practice wallet does
                      this for you; in your own wallet app, add USDC first — it
                      takes a minute.
                    </p>
                  </details>
                )}
              </div>
            )}

            <div className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="mono-label text-[#F3F7F5]">
                  Where should each payment go?
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setWalletPct(p.w);
                        setSavingsPct(p.y);
                        setSpendPct(p.s);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border font-mono text-[11px] cursor-pointer transition ${
                        walletPct === p.w &&
                        savingsPct === p.y &&
                        spendPct === p.s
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
                yieldPct={savingsPct}
                spendPct={spendPct}
                amounts={
                  amountValid
                    ? {
                        wallet: pocketPreview(walletPct),
                        yield: pocketPreview(savingsPct),
                        spend: pocketPreview(spendPct),
                      }
                    : undefined
                }
              />

              <p
                className="text-xs text-[#9FB3AA] leading-relaxed"
                aria-live="polite"
              >
                {amountValid ? (
                  <>
                    If someone pays{" "}
                    <strong className="text-[#F3F7F5] font-mono">
                      {formatUsd(previewUsd)} ({formatNgn(previewNgn)})
                    </strong>
                    , you would get {pocketPreview(walletPct)} to spend,{" "}
                    {pocketPreview(savingsPct)} put aside, and{" "}
                    {pocketPreview(spendPct)} for home — automatically.
                  </>
                ) : (
                  "Set a goal above and this preview shows, in dollars and naira, what lands in each pocket."
                )}
              </p>

              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label className="block font-mono text-[11px] uppercase tracking-wider text-[#10B981] mb-1">
                    Send home %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={walletPct}
                    onChange={(e) => setWalletPct(Number(e.target.value))}
                    className="w-full min-h-[42px] px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.12] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[11px] uppercase tracking-wider text-[#34D399] mb-1">
                    Save %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={savingsPct}
                    onChange={(e) => setSavingsPct(Number(e.target.value))}
                    className="w-full min-h-[42px] px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.12] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[11px] uppercase tracking-wider text-[#F59E0B] mb-1">
                    Send home %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={spendPct}
                    onChange={(e) => setSpendPct(Number(e.target.value))}
                    className="w-full min-h-[42px] px-2.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.12] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
              </div>

              <p className="text-xs text-[#9FB3AA] flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" />
                <span>
                  <strong>Save</strong> puts that slice aside in a wallet you
                  control. It does not earn interest — nobody here promises
                  returns.
                </span>
              </p>
              {tab === "create" &&
                !savingsWallet.trim() &&
                !spendWallet.trim() && (
                  <p className="text-xs text-[#F59E0B] leading-relaxed">
                    Heads-up: unless you add different addresses below, all
                    three pockets land in your one wallet. The split is still
                    recorded — it only separates the money once each pocket has
                    its own home.
                  </p>
                )}

              {splitSum !== 100 && (
                <div className="text-xs font-mono text-[#F59E0B]">
                  Your pockets add up to {splitSum}% — make them total 100% to
                  continue.
                </div>
              )}
            </div>

            {tab === "create" && (
              <details className="rounded-xl bg-[#050908] border border-white/[0.08] px-4 py-3 group">
                <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
                  <span>
                    Optional: send Save or Send-home money to someone else
                  </span>
                  <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-3 pt-3">
                  <p className="text-xs text-[#9FB3AA]">
                    Leave these blank and everything comes to you (
                    {publicKey
                      ? shortenStellar(publicKey, 5)
                      : "once you connect"}
                    ). Add an address only if that pocket should go straight to
                    another person — for example, Send home to your mum.
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-mono text-[11px] text-[#34D399] uppercase mb-1">
                        Save pocket goes to (optional)
                      </label>
                      <input
                        value={savingsWallet}
                        onChange={(e) => setSavingsWallet(e.target.value)}
                        placeholder="Their wallet address (starts with G)"
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#0B1210] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                      />
                      {savingsAddrErr && (
                        <p className="text-xs text-[#F87171] mt-1">
                          {savingsAddrErr}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block font-mono text-[11px] text-[#F59E0B] uppercase mb-1">
                        Send-home pocket goes to (optional)
                      </label>
                      <input
                        value={spendWallet}
                        onChange={(e) => setSpendWallet(e.target.value)}
                        placeholder="Their wallet address (starts with G)"
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg bg-[#0B1210] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                      />
                      {spendAddrErr && (
                        <p className="text-xs text-[#F87171] mt-1">
                          {spendAddrErr}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </details>
            )}

            {error && (
              <div
                ref={errorRef}
                role="alert"
                aria-live="polite"
                className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-4 text-xs text-[#F87171] space-y-1"
              >
                <div className="flex items-start gap-2 font-bold">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error.message}</span>
                </div>
                <p className="text-[#F3F7F5]/85 pl-6">{error.nextStep}</p>
              </div>
            )}

            <button
              disabled={busy || splitSum !== 100}
              type="submit"
              className={`w-full min-h-[48px] py-3.5 rounded-xl disabled:opacity-45 font-extrabold text-sm cursor-pointer transition ${
                tab === "create"
                  ? "bg-[#10B981] hover:bg-[#34D399] text-[#050908]"
                  : "bg-[#F59E0B] hover:bg-[#F59E0B]/90 text-[#050908]"
              }`}
            >
              {busy
                ? tab === "create"
                  ? "Making your link…"
                  : "Sorting your practice payment…"
                : tab === "create"
                  ? canSign
                    ? "Step 3 · Check & make my link"
                    : "Get started & make my link"
                  : "Try a practice payment"}
            </button>

            {walletTxResult && (
              <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#34D399]">
                  <CheckCircle2 className="w-4 h-4" />
                  Your link is ready — send it to whoever is paying you.
                  (Practice mode, link #{walletTxResult.linkId}.)
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <Link
                    href={`/pay/${walletTxResult.linkId}`}
                    className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold inline-flex items-center gap-1"
                  >
                    See what they will see
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => shareLink(walletTxResult.linkId, title)}
                    className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#050908] border border-white/[0.12] text-[#F3F7F5] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#34D399]" />
                    {copied === `share-${walletTxResult.linkId}`
                      ? "Copied — paste it anywhere"
                      : "Share my link"}
                  </button>
                  <a
                    href={walletTxResult.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[38px] px-3 py-2 rounded-lg bg-[#050908] text-[#38BDF8] hover:underline font-mono inline-flex items-center gap-1"
                  >
                    See proof it worked (
                    {shortenStellar(walletTxResult.hash, 5)})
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
                    Done — your practice payment sorted itself (link #
                    {demoResult.linkId})
                  </span>
                  <Link
                    href={`/pay/${demoResult.linkId}`}
                    className="text-[#F59E0B] hover:underline font-semibold"
                  >
                    See what payers see →
                  </Link>
                </div>

                <SplitBar
                  walletPct={walletPct}
                  yieldPct={savingsPct}
                  spendPct={spendPct}
                  amounts={{
                    wallet: `${formatPrimaryFiat(
                      fromStroops(demoResult.split.to_wallet),
                    )} (${fromStroops(demoResult.split.to_wallet).toFixed(1)} XLM)`,
                    yield: `${formatPrimaryFiat(
                      fromStroops(demoResult.split.to_yield),
                    )} (${fromStroops(demoResult.split.to_yield).toFixed(1)} XLM)`,
                    spend: `${formatPrimaryFiat(
                      fromStroops(demoResult.split.to_spend),
                    )} (${fromStroops(demoResult.split.to_spend).toFixed(1)} XLM)`,
                  }}
                />

                <div className="flex flex-wrap gap-4 pt-1 font-mono text-xs">
                  <a
                    href={demoResult.registerTx.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                  >
                    Proof the link was made (
                    {shortenStellar(demoResult.registerTx.hash, 5)})
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href={demoResult.depositMuxedTx.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                  >
                    Proof it sorted itself (
                    {shortenStellar(demoResult.depositMuxedTx.hash, 5)})
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}
          </form>
        </div>

        {/* Right: Active Shareable Links */}
        <div className="lg:col-span-5 min-w-0 space-y-5">
          <div className="glass-panel rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#10B981]" />
                {listFilter === "mine"
                  ? "My links"
                  : "Links people are sharing"}
              </h2>
              <span className="font-mono text-xs text-[#9FB3AA]">
                {linksLoading
                  ? "..."
                  : `${links.length} link${links.length === 1 ? "" : "s"}`}
              </span>
            </div>
            <div className="flex items-center gap-1.5 bg-[#050908] p-1 rounded-xl border border-white/[0.08]">
              {[
                { k: "all" as const, label: "Everyone's" },
                { k: "mine" as const, label: "My links" },
              ].map((f) => (
                <button
                  key={f.k}
                  type="button"
                  disabled={f.k === "mine" && !publicKey}
                  title={
                    f.k === "mine" && !publicKey
                      ? "Get started first, then your links show up here"
                      : undefined
                  }
                  onClick={() => setListFilter(f.k)}
                  className={`flex-1 min-h-[34px] py-1.5 px-3 rounded-lg text-xs font-bold cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
                    listFilter === f.k
                      ? "bg-[#10B981] text-[#050908]"
                      : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {listFilter === "all" && (
              <p className="text-xs text-[#9FB3AA]">
                Practice links are public, so this shows everyone&apos;s recent
                links — not just yours.
                {!publicKey && " Get started to see only your own."}
              </p>
            )}

            {linksLoading ? (
              <div className="space-y-3" aria-label="Loading your links">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-28 rounded-2xl bg-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            ) : linksError ? (
              <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-4 text-xs space-y-2.5">
                <p className="text-[#F87171] font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  {linksError}
                </p>
                <button
                  type="button"
                  onClick={() => loadRouter(listFilter)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#050908] border border-white/[0.12] text-[#F3F7F5] font-semibold cursor-pointer"
                >
                  Try again
                </button>
              </div>
            ) : links.length === 0 ? (
              <p className="text-xs text-[#9FB3AA]">
                {listFilter === "mine"
                  ? "No links yet — that is fine. Make your first one on the left (about a minute), then share it on WhatsApp or wherever your payer is. It will show up here."
                  : "Nothing here yet. Be the first: make a link on the left, share it, and watch payments sort themselves."}
              </p>
            ) : (
              <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                {links.map((l) => {
                  const fundedXlm = fromStroops(l.funded_amount);
                  return (
                    <div
                      key={l.id}
                      className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={`/pay/${l.id}`}
                            className="font-bold text-sm text-[#F3F7F5] hover:text-[#34D399] inline-flex items-center gap-1"
                          >
                            <span className="truncate">{l.title}</span>
                            <ArrowUpRight className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                          </Link>
                          <div className="font-mono text-xs text-[#9FB3AA] flex flex-wrap items-center gap-1.5">
                            <span>
                              {l.contributions} payment
                              {l.contributions === 1 ? "" : "s"} so far
                            </span>
                            {linkAssetLabel(l.asset) ? (
                              <span className="px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#34D399] font-bold">
                                {linkAssetLabel(l.asset) === "USDC"
                                  ? "Dollars (USDC)"
                                  : "Stellar (XLM)"}
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9FB3AA]">
                                Currency not shown
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          {linkAssetLabel(l.asset) === "USDC" ? (
                            <>
                              <div className="text-sm font-bold text-[#34D399]">
                                {formatUsd(fundedXlm)}
                              </div>
                              <div className="text-[11px] text-[#9FB3AA]">
                                {fundedXlm.toFixed(2)} USDC received so far
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-sm font-bold text-[#34D399]">
                                {formatPrimaryFiat(fundedXlm)}
                              </div>
                              <div className="text-[11px] text-[#9FB3AA]">
                                {fundedXlm.toFixed(1)}{" "}
                                {linkAssetLabel(l.asset) === "XLM"
                                  ? "XLM"
                                  : "units"}{" "}
                                received so far
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      <SplitBar
                        compact
                        walletPct={l.split_wallet_bps / 100}
                        yieldPct={l.split_yield_bps / 100}
                        spendPct={l.split_spend_bps / 100}
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs">
                        <div className="flex flex-wrap items-center gap-3">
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
                            {copied === `share-${l.id}`
                              ? "Copied — paste it anywhere"
                              : "Share"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              copy(
                                `link-${l.id}`,
                                `${window.location.origin}/pay/${l.id}`,
                              )
                            }
                            className="inline-flex items-center gap-1.5 text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
                          >
                            {copied === `link-${l.id}` ? (
                              <Check className="w-3.5 h-3.5 text-[#10B981]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copied === `link-${l.id}`
                              ? "Link copied"
                              : "Copy link"}
                          </button>
                          <button
                            type="button"
                            onClick={() => copy(`addr-${l.id}`, l.muxedAddress)}
                            title={l.muxedAddress}
                            className="font-mono text-[11px] text-[#9FB3AA] hover:text-[#34D399] cursor-pointer"
                          >
                            {copied === `addr-${l.id}`
                              ? "Address copied"
                              : "Copy payment address (advanced)"}
                          </button>
                        </div>
                        <Link
                          href={`/pay/${l.id}`}
                          className="font-semibold text-[#34D399] hover:underline"
                        >
                          See what payers see →
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Protocol Details tucked cleanly under Advanced / Verify on Ledger */}
          <details className="glass-panel rounded-2xl p-5 group">
            <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
              <span className="mono-label">
                Details for the curious — payment address & QR code
              </span>
              <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4 space-y-4">
              <p className="text-xs text-[#9FB3AA]">
                Behind the scenes, each link has one smart payment address (
                <span className="font-mono text-[#F3F7F5]">W...</span>, Stellar
                CAP-84) so payments find the right pockets without any memo
                codes. You never need this to get paid.
              </p>
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  value={muxedIdInput}
                  onChange={(e) => setMuxedIdInput(e.target.value)}
                  placeholder="Link number (e.g. 1001)"
                  className="flex-1 min-w-0 min-h-[40px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs font-mono text-[#F3F7F5] outline-none"
                />
                <button
                  type="button"
                  onClick={handleEncode}
                  className="px-3.5 py-2 rounded-xl bg-[#10B981] text-[#050908] font-bold text-xs cursor-pointer"
                >
                  Show its address
                </button>
              </div>
              {encodedW && (
                <div className="bg-[#050908] border border-white/[0.08] rounded-xl p-3 space-y-2 text-xs">
                  {encodedW.qrDataUrl && (
                    <img
                      src={encodedW.qrDataUrl}
                      alt="QR code for this payment address"
                      className="w-28 h-28 mx-auto rounded-lg bg-white p-1"
                    />
                  )}
                  <div className="font-mono break-all text-[#F59E0B] text-xs">
                    {encodedW.wAddress}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-2 border-t border-white/[0.06]">
                <input
                  value={decodeInput}
                  onChange={(e) => setDecodeInput(e.target.value)}
                  placeholder="Paste a W... address to check it"
                  className="flex-1 min-w-0 min-h-[40px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-xs font-mono text-[#F3F7F5] outline-none"
                />
                <button
                  type="button"
                  onClick={handleDecode}
                  className="px-3.5 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] text-[#F3F7F5] text-xs font-bold cursor-pointer"
                >
                  Check it
                </button>
              </div>
              {decodedResult && (
                <div className="bg-[#050908] rounded-xl p-3 text-xs font-mono space-y-1">
                  <div className="text-[#9FB3AA] break-all">
                    Splitter contract:{" "}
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

      {/* Explicit Pre-Sign Confirmation Modal */}
      <ConfirmActionModal
        open={confirmOpen}
        title={
          tab === "create"
            ? "Check before your link goes live"
            : "Check your practice payment"
        }
        subtitle={title.trim() || "Your new link"}
        recipientAddress={tab === "create" ? publicKey || undefined : undefined}
        recipientLabel={
          tab === "create"
            ? `Payments come to you (${shortenStellar(publicKey || "", 6)}) — right?`
            : undefined
        }
        amountFiat={`${amountFmt.primaryFiat} (${amountFmt.secondaryFiat})`}
        amountCrypto={`≈ ${amountFmt.xlmText}`}
        feeFiat={feeFmt.primaryFiat}
        feeCrypto={feeFmt.xlmText}
        totalFiat={
          tab === "create"
            ? `${feeFmt.primaryFiat} tiny network fee only — your goal amount is not taken from you`
            : `${amountFmt.primaryFiat} (${amountFmt.secondaryFiat})`
        }
        totalCrypto={
          tab === "create"
            ? `≈ ${feeFmt.xlmText}`
            : `≈ ${(computedXlm + feeXlm).toFixed(4)} XLM`
        }
        extraRows={[
          {
            label: "Your pockets",
            value: `${walletPct}% Spend · ${savingsPct}% Save · ${spendPct}% Send home`,
            mono: true,
            accent: "emerald",
          },
          ...(tab === "create"
            ? [
                {
                  label: "Save pocket goes to",
                  value: shortenStellar(effectiveSavingsAddr, 6),
                  subvalue:
                    effectiveSavingsAddr === publicKey
                      ? "You"
                      : "Someone else — double-check this address",
                  mono: true,
                },
                {
                  label: "Send-home pocket goes to",
                  value: shortenStellar(effectiveSpendAddr, 6),
                  subvalue:
                    effectiveSpendAddr === publicKey
                      ? "You"
                      : "Someone else — double-check this address",
                  mono: true,
                },
              ]
            : []),
        ]}
        confirmLabel={tab === "create" ? "Yes, make my link" : "Yes, try it"}
        simulationParams={
          tab === "create" && canSign && amountValid && splitSum === 100
            ? {
                operation: "router_register_link",
                mode,
                title: title.trim() || "Payment Link",
                asset: linkAsset,
                targetXlm: computedXlm,
                targetAmount:
                  linkAsset === "USDC"
                    ? currency === "USD"
                      ? activeFiatNum
                      : Math.max(1, Number((computedXlm * xlmUsd).toFixed(2)))
                    : computedXlm,
                splitWalletBps: walletPct * 100,
                splitYieldBps: savingsPct * 100,
                splitSpendBps: spendPct * 100,
                yieldVault: effectiveSavingsAddr,
                spendSink: effectiveSpendAddr,
              }
            : null
        }
        busy={busy}
        onConfirm={handleConfirmedExecute}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
