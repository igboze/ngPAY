"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Link2,
  ShieldCheck,
  Globe,
  Send,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  ChevronDown,
  Split,
  Smartphone,
  QrCode,
  Info,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { useStellarWallet } from "@/components/WalletProvider";
import { usePwa } from "@/components/PwaManager";
import { useCurrency } from "@/components/CurrencyProvider";
import {
  formatFiatFirstFromXlm,
  formatNgn,
  formatSpreadPercent,
  formatUsd,
  fromStroops,
  shortenStellar,
} from "@/lib/format";
import {
  STELLAR_CONFIG,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/stellar-config";

interface HealthResponse {
  contracts: {
    router: string;
    oracleGuard: string;
    policyVault: string;
  };
}

interface RouterEvent {
  id: string;
  ledger: number;
  txHash: string;
  value?: Record<string, unknown> | null;
}

interface RouterResponse {
  stats: {
    total_deposits: string;
  };
  events: RouterEvent[];
}

export default function HomePage() {
  const { publicKey, xlmBalance } = useStellarWallet();
  const { canInstall, openInstallSheet } = usePwa();
  const {
    currency,
    setCurrency,
    ngnPerUsd,
    xlmUsd,
    xlmSpreadBps,
    rateLoaded,
    rateError,
    refreshRates,
    formatPrimaryFiat,
    formatSecondaryFiat,
  } = useCurrency();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [routerData, setRouterData] = useState<RouterResponse | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(false);
  const [previewAmount, setPreviewAmount] = useState<number>(500);

  useEffect(() => {
    setPreviewAmount(currency === "NGN" ? 500000 : 500);
  }, [currency]);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => {});
    fetch("/api/router")
      .then((r) => {
        if (!r.ok) throw new Error("router fetch failed");
        return r.json();
      })
      .then(setRouterData)
      .catch(() => setActivityError(true))
      .finally(() => setActivityLoading(false));
  }, []);

  const handleSwitchPreviewCurrency = (next: "USD" | "NGN") => {
    setCurrency(next);
    setPreviewAmount(next === "NGN" ? 500000 : 500);
  };

  const previewUsd =
    currency === "NGN" ? previewAmount / ngnPerUsd : previewAmount;
  const previewNgn =
    currency === "NGN" ? previewAmount : previewAmount * ngnPerUsd;
  const previewXlm = xlmUsd > 0 ? previewUsd / xlmUsd : 0;

  const formatPocket = (pct: number) => {
    const shareUsd = previewUsd * (pct / 100);
    const shareNgn = previewNgn * (pct / 100);
    return currency === "NGN" ? formatNgn(shareNgn) : formatUsd(shareUsd, 0);
  };

  const describeReceipt = (ev: RouterEvent): string => {
    const v = ev.value && typeof ev.value === "object" ? ev.value : null;
    if (!v) return "Verified Testnet payment activity";
    if ("total_amount" in v) {
      const totalXlm = fromStroops(String(v.total_amount));
      const f = formatFiatFirstFromXlm(
        totalXlm,
        { ngnPerUsd, xlmUsd },
        currency
      );
      return `Testnet payment ${f.primaryFiat} (${f.xlmText}) — split across Wallet, Savings & Spend`;
    }
    if ("target_amount" in v) {
      return `Created Payment Link — ${Number(v.split_wallet_bps || 0) / 100}% Wallet · ${Number(v.split_yield_bps || 0) / 100}% Savings · ${Number(v.split_spend_bps || 0) / 100}% Spend`;
    }
    return "Verified Testnet ledger activity";
  };

  const presets = currency === "NGN" ? [50000, 250000, 1000000] : [100, 500, 2000];

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Mobile-First Balance & Single Clear Primary CTA */}
      <section className="md:hidden orbit-card rounded-3xl p-5 space-y-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">
              {publicKey ? "Your Testnet Balance" : "ngPAY Orbit"}
            </div>
            {publicKey ? (
              <>
                <div className="text-3xl font-extrabold font-mono text-[#F3F7F5] mt-1">
                  {formatPrimaryFiat(xlmBalance)}
                </div>
                <div className="text-xs font-mono text-[#9FB3AA] mt-0.5">
                  {formatSecondaryFiat(xlmBalance)} · {xlmBalance.toFixed(1)}{" "}
                  test XLM
                </div>
              </>
            ) : (
              <>
                <div className="text-2xl font-extrabold text-[#F3F7F5] mt-1 leading-tight">
                  Freelancer income, split at receipt.
                </div>
                <div className="text-xs text-[#9FB3AA] mt-1">
                  One link for every client — wallet, savings, and spend
                  divided in the payment itself. Free on Stellar Testnet.
                </div>
              </>
            )}
          </div>
          {canInstall && (
            <button
              type="button"
              onClick={openInstallSheet}
              aria-label="Install the ngPAY Orbit web app — no app store needed"
              title="Install the web app — no app store needed"
              className="px-2.5 min-h-[44px] rounded-xl bg-[#050908]/80 border border-white/[0.12] text-xs font-semibold text-[#34D399] inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Install web app
            </button>
          )}
        </div>

        {/* One primary CTA on mobile; the demo is clearly secondary */}
        <div className="space-y-2.5">
          <Link
            href="/links"
            className="w-full min-h-[48px] py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-sm inline-flex items-center justify-center gap-2 transition"
          >
            <Link2 className="w-4 h-4" />
            Create a Payment Link
          </Link>
          <Link
            href="/judge"
            className="w-full min-h-[44px] py-2.5 rounded-xl bg-transparent border border-white/[0.16] text-[#F3F7F5] font-semibold text-sm inline-flex items-center justify-center gap-2 transition"
          >
            <Split className="w-4 h-4 text-[#34D399]" />
            See a real split (demo)
          </Link>
        </div>

        {/* One-tap answers: how the client pays, how cash-out works */}
        <div className="space-y-2 text-sm">
          <details className="rounded-xl bg-[#050908]/70 border border-white/[0.08] px-3.5 py-2.5">
            <summary className="cursor-pointer font-semibold text-[#F3F7F5] min-h-[44px] flex items-center">
              How does my client pay?
            </summary>
            <p className="text-xs text-[#9FB3AA] leading-relaxed pb-1.5">
              You share your link or QR code. Your client opens the checkout
              and pays from a Stellar wallet — today that is free Stellar
              Testnet funds only, so no real money moves yet. The payment
              arrives already split across your pockets.
            </p>
          </details>
          <details className="rounded-xl bg-[#050908]/70 border border-white/[0.08] px-3.5 py-2.5">
            <summary className="cursor-pointer font-semibold text-[#F3F7F5] min-h-[44px] flex items-center">
              How do I cash out?
            </summary>
            <p className="text-xs text-[#9FB3AA] leading-relaxed pb-1.5">
              Right now you can&apos;t cash out real money — ngPAY Orbit runs
              on Stellar Testnet and the mainnet cash-out corridor is not live
              yet. See the current status on{" "}
              <Link href="/rails" className="text-[#34D399] font-semibold hover:underline">
                Rates &amp; Cash-Out
              </Link>{" "}
              or{" "}
              <Link href="/pilot" className="text-[#34D399] font-semibold hover:underline">
                join the freelancer pilot
              </Link>{" "}
              to be emailed when a corridor opens.
            </p>
          </details>
        </div>
      </section>

      {/* Main Hero + Interactive Split Preview */}
      <section className="relative overflow-hidden rounded-3xl glass-panel p-5 sm:p-10">
        <svg
          aria-hidden="true"
          viewBox="0 0 600 600"
          className="pointer-events-none absolute -right-24 -top-24 w-[440px] h-[440px] opacity-30"
        >
          <circle
            cx="300"
            cy="300"
            r="120"
            fill="none"
            stroke="#10B981"
            strokeOpacity="0.35"
            strokeWidth="1"
          />
          <circle
            cx="300"
            cy="300"
            r="195"
            fill="none"
            stroke="#34D399"
            strokeOpacity="0.22"
            strokeWidth="1"
          />
          <circle
            cx="300"
            cy="300"
            r="270"
            fill="none"
            stroke="#F3F7F5"
            strokeOpacity="0.1"
            strokeWidth="1"
          />
          <circle cx="438" cy="162" r="7" fill="#F59E0B" />
        </svg>

        <div className="relative grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="mono-label text-[#34D399]">
              ngPAY Orbit · Money that routes itself · Stellar Testnet
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[#F3F7F5]">
              Freelancer income,{" "}
              <span className="text-[#10B981]">split the moment</span>{" "}
              <span className="text-[#F59E0B]">it lands.</span>
            </h1>

            <p className="text-[#9FB3AA] text-sm sm:text-lg max-w-2xl leading-relaxed">
              You&apos;re a designer in Lagos, a developer in Nairobi, a writer
              in Accra — clients abroad pay one Orbit Link, and the money
              arrives already divided across your{" "}
              <strong className="text-[#F3F7F5]">
                wallet, savings, and spend
              </strong>{" "}
              pockets, in a single Stellar transaction. No manual sorting
              after payday. Protected Naira exchange rates, family budgets,
              and agent payments are the supporting proof — with identical
              access on the{" "}
              <strong className="text-[#F3F7F5]">
                Web App and Telegram (Bot + Mini App)
              </strong>
              .
            </p>

            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <div className="rounded-2xl bg-[#050908]/70 border border-white/[0.08] p-4 space-y-1">
                <div className="font-bold text-[#F3F7F5]">How your client pays</div>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">
                  You share one link or QR code; your client opens the
                  checkout and pays from a Stellar wallet. Today that is free
                  Stellar Testnet funds only — no real money moves yet.
                </p>
              </div>
              <div className="rounded-2xl bg-[#050908]/70 border border-white/[0.08] p-4 space-y-1">
                <div className="font-bold text-[#F3F7F5]">How you cash out</div>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">
                  Real-money cash-out is not live yet — the mainnet corridor
                  is still being built. Check{" "}
                  <Link href="/rails" className="text-[#34D399] font-semibold hover:underline">
                    Rates &amp; Cash-Out
                  </Link>{" "}
                  for status, or{" "}
                  <Link href="/pilot" className="text-[#34D399] font-semibold hover:underline">
                    join the pilot
                  </Link>
                  .
                </p>
              </div>
            </div>

            {/* Desktop actions — mobile has its single primary CTA in the card above */}
            <div className="hidden md:flex flex-wrap gap-3 pt-1">
              <Link
                href="/links"
                className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-sm transition"
              >
                <Link2 className="w-4 h-4" strokeWidth={2} />
                Create a Payment Link
              </Link>
              <Link
                href="/judge"
                className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-[#10B981]/40 text-[#F3F7F5] font-semibold text-sm transition"
              >
                <Split className="w-4 h-4 text-[#34D399]" strokeWidth={1.75} />
                See a real split (demo)
              </Link>
              <Link
                href="/pay/1001"
                className="hidden sm:inline-flex min-h-[46px] items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] text-[#F3F7F5] font-semibold text-sm transition"
              >
                <QrCode className="w-4 h-4 text-[#F59E0B]" strokeWidth={1.75} />
                Try the sample checkout (Testnet)
              </Link>
              <Link
                href="/telegram"
                className="hidden sm:inline-flex min-h-[46px] items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] font-semibold text-sm transition"
              >
                <Send className="w-4 h-4 text-[#34D399]" strokeWidth={1.75} />
                Use in Telegram
              </Link>
            </div>
          </div>

          {/* Interactive Incoming Payment Simulator (Fiat-First, Switchable USD / NGN) */}
          <div className="lg:col-span-5">
            <div className="orbit-card rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="mono-label text-[#34D399]">
                    {rateLoaded
                      ? "Protected Exchange Rate · USD / NGN"
                      : "Exchange Rate · USD / NGN"}
                  </div>
                  {rateLoaded ? (
                    <div className="text-2xl sm:text-3xl font-extrabold font-mono text-[#F3F7F5] mt-1">
                      {formatNgn(ngnPerUsd)}
                      <span className="text-xs text-[#9FB3AA] font-normal">
                        {" "}
                        / $1 USD
                      </span>
                    </div>
                  ) : (
                    <div className="h-8 w-44 rounded-lg bg-white/[0.08] animate-pulse mt-1" />
                  )}
                </div>
                {rateLoaded && xlmSpreadBps !== null ? (
                  <span className="px-2.5 py-1 rounded-lg bg-[#050908]/70 border border-[#10B981]/30 text-[#34D399] font-mono text-[11px] shrink-0">
                    {formatSpreadPercent(xlmSpreadBps)}
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="px-2.5 py-1 rounded-lg bg-[#050908]/70 border border-white/[0.12] text-[#9FB3AA] font-mono text-[11px] shrink-0"
                  >
                    —
                  </span>
                )}
              </div>

              <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#9FB3AA]">
                    Preview a client payment landing (illustration)
                  </span>
                  <div className="flex items-center gap-1">
                    {(["USD", "NGN"] as const).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        aria-pressed={currency === cur}
                        aria-label={`Preview display currency: ${cur}`}
                        title={`Display currency: ${cur}`}
                        onClick={() => handleSwitchPreviewCurrency(cur)}
                        className={`px-2.5 min-h-[44px] min-w-[44px] rounded-md font-mono text-[11px] cursor-pointer ${
                          currency === cur
                            ? "bg-white/[0.12] text-[#F3F7F5] font-bold"
                            : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                        }`}
                      >
                        {cur}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {presets.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setPreviewAmount(amt)}
                      className={`px-2.5 min-h-[44px] rounded-lg font-mono text-xs cursor-pointer transition ${
                        previewAmount === amt
                          ? "bg-[#10B981] text-[#050908] font-bold"
                          : "bg-[#050908]/70 text-[#9FB3AA] hover:text-[#F3F7F5]"
                      }`}
                    >
                      {currency === "NGN" ? formatNgn(amt) : formatUsd(amt, 0)}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono">
                  <span className="text-xl font-bold text-[#F3F7F5]">
                    {currency === "NGN"
                      ? formatNgn(previewNgn)
                      : formatUsd(previewUsd, 0)}
                  </span>
                  <span className="text-xs text-[#F59E0B]">
                    {rateLoaded ? (
                      <>
                        ≈{" "}
                        {currency === "NGN"
                          ? formatUsd(previewUsd, 2)
                          : formatNgn(previewNgn)}{" "}
                        · {previewXlm.toFixed(1)} test XLM
                      </>
                    ) : (
                      "≈ — · waiting for the live rate"
                    )}
                  </span>
                </div>

                <SplitBar
                  walletPct={60}
                  yieldPct={25}
                  spendPct={15}
                  amounts={{
                    wallet: rateLoaded ? formatPocket(60) : "—",
                    yield: rateLoaded ? formatPocket(25) : "—",
                    spend: rateLoaded ? formatPocket(15) : "—",
                  }}
                />

                <ul className="space-y-1.5 text-xs text-[#9FB3AA] leading-relaxed">
                  <li>
                    <strong className="text-[#F3F7F5]">Wallet</strong> — money
                    you can use right away.
                  </li>
                  <li>
                    <strong className="text-[#F3F7F5]">Savings</strong> — set
                    aside the moment you are paid. No yield is promised today.
                  </li>
                  <li>
                    <strong className="text-[#F3F7F5]">Spend</strong> — your
                    everyday spending pocket, kept separate from savings.
                  </li>
                  <li className="text-[#F3F7F5]">
                    One wallet can hold all three; add separate addresses
                    anytime.
                  </li>
                </ul>

                {rateError && !rateLoaded && (
                  <p
                    role="status"
                    className="text-xs text-[#F59E0B] flex flex-wrap items-center gap-2"
                  >
                    <span>
                      {rateError} Amounts above stay blank rather than guess
                      from a fallback rate.
                    </span>
                    <button
                      type="button"
                      onClick={() => refreshRates()}
                      className="font-semibold text-[#34D399] hover:underline cursor-pointer min-h-[44px] px-1"
                    >
                      Retry
                    </button>
                  </p>
                )}

                <p className="text-xs text-[#9FB3AA] flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" />
                  <span>
                    <strong>Savings</strong> routes funds to your chosen savings
                    wallet. No yield rate is promised on Testnet.
                  </span>
                </p>
              </div>

              <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
                <Link
                  href="/pay/1001"
                  className="text-[#34D399] hover:text-[#10B981] font-semibold inline-flex items-center gap-1"
                >
                  Try the sample checkout (Testnet demo link){" "}
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <span className="font-mono text-xs text-[#9FB3AA]">
                  {activityLoading
                    ? "— TESTNET SPLITS"
                    : activityError || !routerData
                      ? "SPLIT COUNT UNAVAILABLE"
                      : `${routerData.stats.total_deposits} TESTNET SPLITS`}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Four Plain-English User Outcomes */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">
              One hero flow · supporting proof
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F3F7F5] mt-1">
              Split at receipt — guarded the rest of the way
            </h2>
          </div>
          {canInstall && (
            <button
              type="button"
              onClick={openInstallSheet}
              className="text-xs font-semibold text-[#34D399] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Install the web app (no app store needed)
            </button>
          )}
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              pillar: "01 · ROUTE",
              title: "Payment Links",
              status: "LIVE ON STELLAR TESTNET",
              statusTone: "emerald",
              desc: "Share one payment link or QR code with every client, everywhere. They pay once — your rules do the rest.",
              cta: "Create a link",
              href: "/links",
              icon: Link2,
            },
            {
              pillar: "02 · SPLIT",
              title: "Split at Receipt (Hero Flow)",
              status: "LIVE ON STELLAR TESTNET",
              statusTone: "emerald",
              desc: "Every client payment divides instantly into Wallet, Savings, and Spend in one settlement — income that arrives already budgeted. Savings earns no yield today.",
              cta: "Run the 1-click judge demo",
              href: "/judge",
              icon: Split,
            },
            {
              pillar: "03 · GUARD",
              title: "Family & Team Budgets",
              status: "LIVE ON STELLAR TESTNET",
              statusTone: "emerald",
              desc: "Give family or staff a weekly spending limit with approved merchants, 1-tap pause, and a backup emergency lock.",
              cta: "Set a budget",
              href: "/vault",
              icon: ShieldCheck,
            },
            {
              pillar: "04 · RAILS",
              title: "Rates & Cash-Out",
              status: "TESTNET + MAINNET ADAPTERS",
              statusTone: "amber",
              desc: "See the USD/NGN rate and whether cash-out is available. If the price feeds disagree, the rate stops instead of guessing. Real-money cash-out is not live yet. Agent payments are a secondary Testnet prototype.",
              cta: "Check rates & cash-out",
              href: "/rails",
              icon: Globe,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.title}
                href={card.href}
                className="group glass-panel rounded-2xl p-5 flex flex-col justify-between gap-5 hover:border-[#10B981]/40 transition"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="mono-label text-[#9FB3AA]">
                      {card.pillar}
                    </span>
                    <Icon
                      className="w-4 h-4 text-[#10B981]"
                      strokeWidth={1.75}
                    />
                  </div>
                  <h3 className="text-lg font-bold text-[#F3F7F5] group-hover:text-[#34D399] transition">
                    {card.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#9FB3AA] leading-relaxed">
                    {card.desc}
                  </p>
                </div>

                <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                  <div
                    className={`font-mono text-[11px] tracking-[0.08em] uppercase ${
                      card.statusTone === "amber"
                        ? "text-[#F59E0B]"
                        : "text-[#34D399]"
                    }`}
                  >
                    {card.status}
                  </div>
                  <div className="text-xs font-semibold text-[#F3F7F5] inline-flex items-center gap-1 group-hover:gap-1.5 transition-all">
                    {card.cta}{" "}
                    <ArrowRight className="w-3.5 h-3.5 text-[#10B981]" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
        <details className="text-xs text-[#9FB3AA]">
          <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold text-[#F3F7F5]">
            Technical details behind card 04 (optional)
          </summary>
          <p className="leading-relaxed pb-2">
            The rate check is a dual-oracle FX circuit breaker (SEP-40): two
            price feeds must agree within a set spread or the flow stops.
            Mainnet anchors, CCTP execution, and NEAR swaps are adapter-stage
            previews, not live. Agent payments (x402/MCP) are a capped,
            Testnet-only prototype — secondary to the freelancer payment-link
            flow above.
          </p>
        </details>
      </section>

      {/* Judge demo + freelancer pilot entry points */}
      <section className="grid md:grid-cols-2 gap-4">
        <Link
          href="/judge"
          className="group orbit-card rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4 hover:border-[#10B981]/60 transition"
        >
          <div className="space-y-2">
            <div className="mono-label text-[#34D399]">
              Judges · under 3 minutes · Testnet
            </div>
            <h2 className="text-xl font-extrabold text-[#F3F7F5]">
              Watch a real split execute — no wallet needed
            </h2>
            <p className="text-sm text-[#9FB3AA] leading-relaxed">
              One click pays the seeded Orbit Link from a fresh
              Friendbot-funded Testnet account and shows the confirmed
              transaction, split breakdown, and before/after balances.
            </p>
          </div>
          <span className="text-sm font-bold text-[#34D399] inline-flex items-center gap-1.5">
            Run the judge demo <ArrowRight className="w-4 h-4" />
          </span>
        </Link>
        <Link
          href="/pilot"
          className="group glass-panel rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4 hover:border-[#10B981]/40 transition"
        >
          <div className="space-y-2">
            <div className="mono-label text-[#F59E0B]">
              Freelancers · pilot list open
            </div>
            <h2 className="text-xl font-extrabold text-[#F3F7F5]">
              Get paid by clients abroad? Join the pilot
            </h2>
            <p className="text-sm text-[#9FB3AA] leading-relaxed">
              Cohorts start on Stellar Testnet with free test funds. Tell us
              how you get paid today and help shape the first mainnet
              corridor.
            </p>
          </div>
          <span className="text-sm font-bold text-[#F3F7F5] inline-flex items-center gap-1.5">
            Join the pilot <ArrowRight className="w-4 h-4 text-[#10B981]" />
          </span>
        </Link>
      </section>

      {/* Recent Verified Activity (with Loading Skeleton) + Quiet Advanced Disclosure */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">
              Don&apos;t trust the screenshot. Check the ledger.
            </div>
            <h2 className="text-lg font-bold text-[#F3F7F5] mt-1">
              Recent Testnet Activity
            </h2>
          </div>
          <Link
            href="/links"
            className="text-xs font-semibold text-[#34D399] hover:underline"
          >
            Create a link →
          </Link>
        </div>

        {activityLoading ? (
          <div className="space-y-2.5" aria-label="Loading recent activity">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-11 rounded-xl bg-white/[0.05] animate-pulse"
              />
            ))}
          </div>
        ) : routerData?.events && routerData.events.length > 0 ? (
          <div className="divide-y divide-white/[0.06]">
            {routerData.events.slice(0, 5).map((ev) => (
              <div
                key={ev.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2
                    className="w-4 h-4 text-[#10B981] shrink-0"
                    strokeWidth={1.75}
                  />
                  <span className="text-[#F3F7F5]">{describeReceipt(ev)}</span>
                </div>
                <a
                  href={stellarExpertTxUrl(ev.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-xs text-[#38BDF8] hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  {shortenStellar(ev.txHash, 5)}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ))}
          </div>
        ) : activityError ? (
          <p role="status" className="text-xs text-[#F59E0B]">
            Recent Testnet activity couldn&apos;t be loaded just now — that
            says nothing about the ledger itself. Refresh in a few seconds to
            try again.
          </p>
        ) : (
          <p className="text-xs text-[#9FB3AA]">
            Create or test a payment link to see verified Stellar Testnet
            receipts here.
          </p>
        )}

        <details className="pt-3 border-t border-white/[0.06] group">
          <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
            <span className="mono-label">
              Advanced / Verify on Ledger (Stellar Testnet Smart Contracts)
            </span>
            <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs text-[#9FB3AA]">
              Every payment split, exchange-rate check, and spending budget runs
              directly on public Stellar Protocol 30 smart contracts.{" "}
              {STELLAR_CONFIG.isTestnet
                ? "Currently running on Stellar Testnet."
                : "Running on Stellar Mainnet."}
              {xlmSpreadBps !== null
                ? ` Dual-oracle XLM feed spread: ${(xlmSpreadBps / 100).toFixed(2)}% (${xlmSpreadBps} bps).`
                : ""}
            </p>
            <div className="grid sm:grid-cols-3 gap-3 text-xs font-mono">
              {[
                {
                  label: "Automatic Payment Splitter (CAP-84 W...)",
                  id: health?.contracts?.router,
                },
                {
                  label: "FX Guard Circuit Breaker (SEP-40)",
                  id: health?.contracts?.oracleGuard,
                },
                {
                  label: "Spending Budget Vault (ML-DSA-65)",
                  id: health?.contracts?.policyVault,
                },
              ].map((c) => (
                <div
                  key={c.label}
                  className="rounded-xl bg-[#050908] border border-white/[0.08] p-3 space-y-1.5"
                >
                  <div className="text-[11px] text-[#9FB3AA] uppercase tracking-wider">
                    {c.label}
                  </div>
                  {c.id ? (
                    <a
                      href={stellarExpertContractUrl(c.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#38BDF8] hover:underline inline-flex items-center gap-1 break-all"
                    >
                      {shortenStellar(c.id, 6)}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-[#9FB3AA]">Loading...</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </details>
      </section>
    </div>
  );
}
