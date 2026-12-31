"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  HeartHandshake,
  Info,
  Link2,
  PiggyBank,
  Play,
  Send,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Wallet,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { useStellarWallet } from "@/components/WalletProvider";
import { usePwa } from "@/components/PwaManager";
import { useCurrency } from "@/components/CurrencyProvider";
import {
  formatFiatFirstFromXlm,
  formatNgn,
  formatUsd,
  fromStroops,
  shortenStellar,
} from "@/lib/format";
import { stellarExpertTxUrl } from "@/lib/stellar-config";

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

const POCKETS = [
  {
    icon: Wallet,
    name: "Spend — money for now",
    pct: 60,
    color: "#10B981",
    plain:
      "For rent, bills, data and transport — the money you reach for first, ready the moment you are paid.",
  },
  {
    icon: PiggyBank,
    name: "Save — money for later",
    pct: 25,
    color: "#34D399",
    plain:
      "Set aside before you can spend it: tax, school fees, a new laptop, slow months. It does not earn interest today — we will say so plainly if that changes.",
  },
  {
    icon: ShoppingBag,
    name: "Send home — money for family",
    pct: 15,
    color: "#F59E0B",
    plain:
      "Kept apart for family support and money you send home, so it is never spent by accident.",
  },
];

const STEPS = [
  {
    title: "Create your payment link",
    body: "Give it a name like “Design work” and choose how each payment should be shared — for example 60% to spend, 25% to save, 15% to send home. It takes about a minute.",
  },
  {
    title: "Share it with your client",
    body: "Send the link or QR code by WhatsApp, email or Telegram. Your client opens it, sees exactly what they are paying, and confirms. No account details to copy, no “did you send it?” messages.",
  },
  {
    title: "Your money lands already sorted",
    body: "The payment arrives divided into your three pockets in one go. You get a receipt you can check anytime — and nothing to sort out after payday.",
  },
];

const WHO = [
  {
    icon: Briefcase,
    title: "Freelancers paid from abroad",
    body: "A client in London pays $500 for a brand project. Instead of one lump sum you promise yourself you will “manage”, $125 is already in savings and $300 is set aside for rent and bills before you touch a kobo. Rent money stays rent money.",
  },
  {
    icon: HeartHandshake,
    title: "Families sending money home",
    body: "Send a weekly allowance that arrives on schedule, with a limit you choose and a pause button if plans change. Mum gets ₦40,000 every Friday for the house — no reminders, no awkward calls.",
  },
  {
    icon: Store,
    title: "Small businesses & teams",
    body: "A shop in Abuja takes a ₦1,000,000 order payment. Stock money, savings for the next rent, and daily running costs separate themselves, so the business account stops doubling as the spending account.",
  },
];

const FAQS = [
  {
    q: "Is my money safe?",
    a: "Right now there is no real money to lose: ngPAY Orbit is in demo mode, so every balance you see is practice money. When real money launches, you will stay in control of your own wallet — we will never ask for your recovery phrase or secret key, and anyone who does is not us. Every payment also leaves a public receipt you can check yourself, instead of trusting a screenshot.",
  },
  {
    q: "How do I cash out to my bank account?",
    a: "Honestly: you cannot yet. Cashing out to a Nigerian bank account is the next thing we are building, and we would rather tell you that now than after you have moved money. Join the pilot and we will email you the moment a real cash-out route opens.",
  },
  {
    q: "What if my client pays the wrong amount?",
    a: "The split still applies to whatever amount actually arrives — if they pay $450 instead of $500, each pocket gets its share of $450. Your receipt shows exactly what came in, so you can show your client and agree a top-up or a refund between yourselves. There is no automatic refund button yet.",
  },
  {
    q: "What is the difference between demo mode and real money?",
    a: "Demo mode uses practice money that costs nothing and cannot be withdrawn — it exists so you can learn the flow safely, and so we can prove it works in public. Real-money mode is not live yet. Nothing you do in the demo can charge your bank account or card.",
  },
  {
    q: "Does my savings pocket earn interest?",
    a: "Not today. Savings simply keeps that money separate and out of everyday reach. If we add earnings later, we will show the rate and the risks in plain language before you opt in — no surprises.",
  },
  {
    q: "Do I need to understand crypto to use this?",
    a: "No. You create a link, share it, and watch your pockets fill — that is the whole job. The technical proof is there if you want it (see the demo and developer pages below), but you never need it to get paid.",
  },
];

export default function HomePage() {
  const { publicKey, xlmBalance } = useStellarWallet();
  const { canInstall, openInstallSheet } = usePwa();
  const {
    currency,
    setCurrency,
    ngnPerUsd,
    xlmUsd,
    rateLoaded,
    rateError,
    rateVerdict,
    rateQuoteUsable,
    rateFreshnessMessage,
    refreshRates,
    formatPrimaryFiat,
    formatSecondaryFiat,
  } = useCurrency();

  const [routerData, setRouterData] = useState<RouterResponse | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(false);
  const [previewAmount, setPreviewAmount] = useState<number>(500);

  useEffect(() => {
    setPreviewAmount(currency === "NGN" ? 500000 : 500);
  }, [currency]);

  useEffect(() => {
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
  // Stale rates: blank the converted amounts rather than guess (M6).
  const ratesUsable = rateLoaded && rateQuoteUsable;

  const formatPocket = (pct: number) => {
    const shareUsd = previewUsd * (pct / 100);
    const shareNgn = previewNgn * (pct / 100);
    return currency === "NGN" ? formatNgn(shareNgn) : formatUsd(shareUsd, 0);
  };

  const describeReceipt = (ev: RouterEvent): string => {
    const v = ev.value && typeof ev.value === "object" ? ev.value : null;
    if (!v) return "A demo payment was sorted into three pockets";
    if ("total_amount" in v) {
      const totalXlm = fromStroops(String(v.total_amount));
      const f = formatFiatFirstFromXlm(
        totalXlm,
        { ngnPerUsd, xlmUsd },
        currency
      );
      return `Demo payment of ${f.primaryFiat} — sorted into Spend, Save & Send home`;
    }
    if ("target_amount" in v) {
      return `Someone created a payment link — ${Number(v.split_wallet_bps || 0) / 100}% Spend · ${Number(v.split_yield_bps || 0) / 100}% Save · ${Number(v.split_spend_bps || 0) / 100}% Send home`;
    }
    return "A demo payment was sorted into three pockets";
  };

  const presets = currency === "NGN" ? [50000, 250000, 1000000] : [100, 500, 2000];

  return (
    <div className="space-y-12 sm:space-y-16">
      {/* Signed-in balance strip */}
      {publicKey && (
        <section className="card-soft px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="eyebrow">Your demo balance</div>
            <div className="text-2xl font-extrabold font-mono text-[#F3F7F5] mt-0.5">
              {formatPrimaryFiat(xlmBalance)}
              <span className="text-xs font-normal text-[#9FB3AA] ml-2">
                {formatSecondaryFiat(xlmBalance)} · practice money
              </span>
            </div>
          </div>
          <Link href="/links" className="btn-primary !min-h-[46px]">
            <Link2 className="w-4 h-4" />
            Create your payment link
          </Link>
        </section>
      )}

      {/* Hero */}
      <section className="relative overflow-hidden rounded-[1.75rem] glass-panel p-6 sm:p-10">
        <svg
          aria-hidden="true"
          viewBox="0 0 600 600"
          className="pointer-events-none absolute -right-24 -top-24 w-[440px] h-[440px] opacity-30"
        >
          <circle cx="300" cy="300" r="120" fill="none" stroke="#10B981" strokeOpacity="0.35" />
          <circle cx="300" cy="300" r="195" fill="none" stroke="#34D399" strokeOpacity="0.22" />
          <circle cx="300" cy="300" r="270" fill="none" stroke="#F3F7F5" strokeOpacity="0.1" />
          <circle cx="438" cy="162" r="7" fill="#F59E0B" />
        </svg>

        <div className="relative grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-5">
            <p className="eyebrow">
              For freelancers, families &amp; small businesses in Nigeria and
              beyond
            </p>
            <h1 className="text-4xl sm:text-6xl font-extrabold leading-[1.05] text-[#F3F7F5]">
              Get paid.{" "}
              <span className="text-[#10B981]">Your money</span>{" "}
              <span className="text-[#F59E0B]">sorts itself.</span>
            </h1>
            <p className="text-[#C7D8CF] text-base sm:text-lg max-w-2xl leading-relaxed">
              Share one payment link with your client. When they pay, the
              money lands already divided — money to spend now, savings for the future, and a pocket to send home. No
              manual sorting after payday, no savings that quietly disappear.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <Link href="/links" className="btn-primary">
                <Link2 className="w-4 h-4" strokeWidth={2} />
                Create your payment link
              </Link>
              <Link href="/judge" className="btn-secondary">
                <Play className="w-4 h-4 text-[#34D399]" strokeWidth={1.75} />
                Watch a demo payment
              </Link>
            </div>

            <ul className="space-y-1.5 text-sm text-[#9FB3AA]">
              <li className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#F3F7F5]">Demo mode</strong> —
                  practice money only, no real funds move yet, and nothing
                  can charge your bank or card.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Send className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
                <span>
                  Works the same on the web and in{" "}
                  <Link href="/telegram" className="text-[#34D399] font-semibold hover:underline">
                    Telegram
                  </Link>{" "}
                  — pick whichever you already use.
                </span>
              </li>
              {canInstall && (
                <li>
                  <button
                    type="button"
                    onClick={openInstallSheet}
                    className="inline-flex items-center gap-2 text-[#34D399] font-semibold hover:underline cursor-pointer min-h-[44px]"
                  >
                    <Smartphone className="w-4 h-4" />
                    Install the app — no app store needed
                  </button>
                </li>
              )}
            </ul>
          </div>

          {/* Interactive preview: what happens when a client pays */}
          <div className="lg:col-span-5">
            <div className="orbit-card rounded-3xl p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#F3F7F5]">
                  See what happens when a client pays you
                </h2>
                <p className="text-sm text-[#9FB3AA] mt-1">
                  Pick an amount. This is the split we suggest — you can
                  change the percentages on your own link.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#F3F7F5]">
                    Client pays
                  </span>
                  <div className="flex items-center gap-1" role="group" aria-label="Preview currency">
                    {(["USD", "NGN"] as const).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        aria-pressed={currency === cur}
                        onClick={() => handleSwitchPreviewCurrency(cur)}
                        className={`px-3 min-h-[44px] min-w-[52px] rounded-full text-xs font-bold cursor-pointer ${
                          currency === cur
                            ? "bg-[#10B981] text-[#050908]"
                            : "bg-white/[0.06] text-[#9FB3AA] hover:text-[#F3F7F5]"
                        }`}
                      >
                        {cur === "NGN" ? "₦ Naira" : "$ Dollars"}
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
                      aria-pressed={previewAmount === amt}
                      className={`px-3 min-h-[44px] rounded-full font-mono text-sm cursor-pointer transition ${
                        previewAmount === amt
                          ? "bg-[#F3F7F5] text-[#050908] font-bold"
                          : "bg-[#050908]/70 text-[#9FB3AA] hover:text-[#F3F7F5]"
                      }`}
                    >
                      {currency === "NGN" ? formatNgn(amt) : formatUsd(amt, 0)}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-2xl font-extrabold font-mono text-[#F3F7F5]">
                    {currency === "NGN"
                      ? formatNgn(previewNgn)
                      : formatUsd(previewUsd, 0)}
                  </span>
                  <span className="text-sm font-mono text-[#F59E0B]">
                    {ratesUsable
                      ? `≈ ${currency === "NGN" ? formatUsd(previewUsd, 2) : formatNgn(previewNgn)}`
                      : "≈ —"}
                  </span>
                </div>

                <SplitBar
                  walletPct={60}
                  yieldPct={25}
                  spendPct={15}
                  amounts={{
                    wallet: ratesUsable ? formatPocket(60) : "—",
                    yield: ratesUsable ? formatPocket(25) : "—",
                    spend: ratesUsable ? formatPocket(15) : "—",
                  }}
                />

                <ul className="space-y-1.5 text-sm text-[#9FB3AA]">
                  <li>
                    <strong className="text-[#F3F7F5]">Spend</strong> — bills, rent and everyday life.
                  </li>
                  <li>
                    <strong className="text-[#F3F7F5]">Save</strong> — put away before you can spend it.
                  </li>
                  <li>
                    <strong className="text-[#F3F7F5]">Send home</strong> — family money, kept separate.
                  </li>
                </ul>

                {rateError && !rateLoaded && (
                  <p role="status" className="text-sm text-[#F59E0B] flex flex-wrap items-center gap-2">
                    <span>
                      We could not load today&apos;s rate, so amounts stay
                      blank rather than guess.
                    </span>
                    <button
                      type="button"
                      onClick={() => refreshRates()}
                      className="font-semibold text-[#34D399] hover:underline cursor-pointer min-h-[44px] px-1"
                    >
                      Try again
                    </button>
                  </p>
                )}

                <p className="text-xs text-[#9FB3AA] flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" />
                  <span>
                    Example only, using{" "}
                    {ratesUsable ? (
                      <>
                        {rateVerdict === "degraded"
                          ? "a guide rate of "
                          : "today's reference rate of "}
                        <span className="font-mono">{formatNgn(ngnPerUsd)} / $1</span>
                      </>
                    ) : (
                      "today's reference rate"
                    )}
                    . Demo payments use practice money.
                  </span>
                </p>
                {rateLoaded && rateFreshnessMessage && (
                  <p role="status" className="text-xs text-[#F59E0B]">
                    {rateFreshnessMessage}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="space-y-6">
        <div className="max-w-2xl">
          <p className="eyebrow">How it works</p>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-[#F3F7F5] mt-1">
            Three steps. Then payday takes care of itself.
          </h2>
        </div>
        <ol className="grid md:grid-cols-3 gap-4">
          {STEPS.map((step, i) => (
            <li key={step.title} className="card-soft p-6 space-y-3">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#10B981] text-[#050908] font-extrabold">
                {i + 1}
              </span>
              <h3 className="text-lg font-bold text-[#F3F7F5]">{step.title}</h3>
              <p className="text-sm text-[#9FB3AA] leading-relaxed">{step.body}</p>
            </li>
          ))}
        </ol>
        <Link href="/links" className="btn-primary">
          <Link2 className="w-4 h-4" />
          Create your payment link
        </Link>
      </section>

      {/* Pockets */}
      <section className="space-y-6">
        <div className="max-w-2xl">
          <p className="eyebrow">Your three pockets</p>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-[#F3F7F5] mt-1">
            One payment, three jobs done
          </h2>
          <p className="text-[#9FB3AA] mt-2 leading-relaxed">
            Most of us already budget like this in our heads. ngPAY Orbit
            just does it at the moment the money arrives — the one moment
            willpower usually loses. One wallet can hold all three pockets,
            or you can send each pocket to a different place.
          </p>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          {POCKETS.map((pocket) => {
            const Icon = pocket.icon;
            return (
              <article key={pocket.name} className="card-soft p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <Icon className="w-6 h-6" style={{ color: pocket.color }} strokeWidth={1.75} />
                  <span className="font-mono text-sm font-bold" style={{ color: pocket.color }}>
                    {pocket.pct}%
                  </span>
                </div>
                <h3 className="text-lg font-bold text-[#F3F7F5]">{pocket.name}</h3>
                <p className="text-sm text-[#9FB3AA] leading-relaxed">{pocket.plain}</p>
                <p className="text-sm font-mono text-[#F3F7F5] pt-1 border-t border-white/[0.06]">
                  {rateLoaded ? formatPocket(pocket.pct) : "—"}{" "}
                  <span className="text-[#9FB3AA] font-sans text-xs">
                    from the example above
                  </span>
                </p>
              </article>
            );
          })}
        </div>
      </section>

      {/* Who it's for */}
      <section className="space-y-6">
        <div className="max-w-2xl">
          <p className="eyebrow">Who it is for</p>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-[#F3F7F5] mt-1">
            Built for how money actually moves here
          </h2>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          {WHO.map((card) => {
            const Icon = card.icon;
            return (
              <article key={card.title} className="card-soft card-soft-hover p-6 space-y-3">
                <Icon className="w-6 h-6 text-[#34D399]" strokeWidth={1.75} />
                <h3 className="text-lg font-bold text-[#F3F7F5]">{card.title}</h3>
                <p className="text-sm text-[#9FB3AA] leading-relaxed">{card.body}</p>
              </article>
            );
          })}
        </div>
        <p className="text-sm text-[#9FB3AA]">
          Examples are illustrations, not promises. Today everything runs in
          demo mode with practice money while we build the real-money routes.{" "}
          <Link href="/pilot" className="text-[#34D399] font-semibold hover:underline">
            Join the pilot
          </Link>{" "}
          to be first when they open.
        </p>
      </section>

      {/* Fees, in plain language */}
      <section className="card-soft p-6 sm:p-8 grid md:grid-cols-2 gap-6 items-center">
        <div className="space-y-2">
          <p className="eyebrow">Fees, plainly</p>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#F3F7F5]">
            Free to try. No surprises later.
          </h2>
          <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
            Demo mode costs nothing — it is practice money. When real money
            launches, you will see the full fee and the exact amount your
            pockets receive <em>before</em> you confirm anything. If a rate
            ever looks wrong, the payment stops instead of guessing with
            your money.
          </p>
        </div>
        <ul className="space-y-3 text-sm">
          {[
            "Creating a payment link: free",
            "Demo payments: free, practice money only",
            "Real-money fees: not set yet — shown upfront before you confirm, never hidden in the rate",
            "Cashing out to a bank: not live yet, so nothing to charge for",
          ].map((line) => (
            <li key={line} className="flex items-start gap-2 text-[#C7D8CF]">
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
              {line}
            </li>
          ))}
          <li>
            <Link href="/fees" className="text-[#34D399] font-semibold hover:underline inline-flex items-center gap-1 min-h-[44px]">
              Read the full fees page <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </li>
        </ul>
      </section>

      {/* FAQ */}
      <section className="space-y-6">
        <div className="max-w-2xl">
          <p className="eyebrow">Questions people actually ask</p>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-[#F3F7F5] mt-1">
            Straight answers, including the “not yet” ones
          </h2>
        </div>
        <div className="space-y-3 max-w-3xl">
          {FAQS.map((faq) => (
            <details key={faq.q} className="faq-item card-soft px-5 py-1">
              <summary className="flex items-center justify-between gap-3 min-h-[52px] font-semibold text-[#F3F7F5]">
                {faq.q}
                <ChevronDown className="faq-chevron w-4 h-4 text-[#34D399] shrink-0" />
              </summary>
              <p className="text-sm text-[#9FB3AA] leading-relaxed pb-4">{faq.a}</p>
            </details>
          ))}
        </div>
        <p className="text-sm text-[#9FB3AA]">
          Still unsure?{" "}
          <Link href="/support" className="text-[#34D399] font-semibold hover:underline">
            Talk to us
          </Link>{" "}
          — a person reads every message.
        </p>
      </section>

      {/* Recent demo payments — quiet proof */}
      <section className="card-soft p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">Proof, not promises</p>
            <h2 className="text-xl font-bold text-[#F3F7F5] mt-1">
              Recent demo payments
              {!activityLoading && !activityError && routerData
                ? ` · ${routerData.stats.total_deposits} sorted so far`
                : ""}
            </h2>
          </div>
          <Link
            href="/judge"
            className="text-sm font-semibold text-[#34D399] hover:underline inline-flex items-center gap-1 min-h-[44px]"
          >
            Watch one happen <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {activityLoading ? (
          <div className="space-y-2.5" aria-label="Loading recent demo payments">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 rounded-xl bg-white/[0.05] animate-pulse" />
            ))}
          </div>
        ) : routerData?.events && routerData.events.length > 0 ? (
          <div className="divide-y divide-white/[0.06]">
            {routerData.events.slice(0, 5).map((ev) => (
              <div
                key={ev.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <span className="flex items-center gap-2.5 min-w-0 text-[#F3F7F5]">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" strokeWidth={1.75} />
                  {describeReceipt(ev)}
                </span>
                <a
                  href={stellarExpertTxUrl(ev.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-[#38BDF8] hover:underline inline-flex items-center gap-1 shrink-0 min-h-[44px]"
                >
                  Check receipt
                  <span className="font-mono">{shortenStellar(ev.txHash, 5)}</span>
                </a>
              </div>
            ))}
          </div>
        ) : activityError ? (
          <p role="status" className="text-sm text-[#F59E0B]">
            We could not load recent demo payments just now. Refresh in a
            few seconds to try again.
          </p>
        ) : (
          <p className="text-sm text-[#9FB3AA]">
            No demo payments to show yet — create a link and yours could be
            the first receipt here.
          </p>
        )}
      </section>

      {/* Final CTA + technical proof, one click away */}
      <section className="relative overflow-hidden rounded-[1.75rem] orbit-card p-6 sm:p-10 text-center space-y-5">
        <h2 className="text-3xl sm:text-4xl font-extrabold text-[#F3F7F5] max-w-2xl mx-auto">
          Your next payment could sort itself.
        </h2>
        <p className="text-[#C7D8CF] max-w-xl mx-auto leading-relaxed">
          Create your link in about a minute, share it with a client, and
          watch your pockets fill — safely, with practice money, while demo
          mode lasts.
        </p>
        <div className="flex flex-col sm:flex-row justify-center gap-3">
          <Link href="/links" className="btn-primary">
            <Link2 className="w-4 h-4" />
            Create your payment link
          </Link>
          <Link href="/pilot" className="btn-secondary">
            Join the pilot for real money
          </Link>
        </div>
        <p className="text-xs text-[#9FB3AA] pt-2">
          Here for the technical proof?{" "}
          <Link href="/judge" className="text-[#34D399] font-semibold hover:underline">
            Run the judge demo
          </Link>{" "}
          or{" "}
          <Link href="/developers" className="text-[#34D399] font-semibold hover:underline">
            read the developer docs
          </Link>
          . Built on Stellar.
        </p>
      </section>
    </div>
  );
}
