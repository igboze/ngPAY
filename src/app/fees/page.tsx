import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

export const metadata: Metadata = { title: "Fees — what things cost" };

const ROWS = [
  {
    item: "Create a payment link",
    today: "Free",
    note: "Plus a tiny network charge paid in free demo tokens (about 0.0001 test XLM) — demo tokens have no cash value.",
  },
  {
    item: "Get paid through your link (with the automatic split)",
    today: "Free",
    note: "Wallet, savings and spend shares arrive together in one payment. Same tiny demo-token network charge.",
  },
  {
    item: "Set up, spend from, or pause a family/team budget",
    today: "Free",
    note: "Same tiny demo-token network charge, paid from the demo account.",
  },
  {
    item: "Check exchange rates",
    today: "Free",
    note: "Rates are shown before you confirm anything. If our two rate sources disagree, we pause rather than guess.",
  },
  {
    item: "Cash in / cash out real money to a bank account",
    today: "Not live yet",
    note: "No partner is connected yet, so there's no fee to quote. When it launches, the fee and the exchange rate will be shown before you confirm — never after, never hidden in the rate without saying so.",
  },
];

export default function FeesPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Fees, in plain language</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          What things cost. No surprises.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          Short answer: today, nothing — ngPAY Orbit is a demo running on
          free test money. Here&apos;s the full picture, including what we
          haven&apos;t decided yet.
        </p>
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="hidden sm:grid grid-cols-[1fr_auto] gap-4 px-5 py-3 bg-[#050908]/80 mono-label text-[#9FB3AA]">
          <span>What you do</span>
          <span>What it costs today</span>
        </div>
        <div className="divide-y divide-white/[0.08] text-sm">
          {ROWS.map((row) => (
            <div key={row.item} className="p-5 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-bold text-[#F3F7F5]">{row.item}</div>
                <div
                  className={`font-mono text-xs font-semibold ${
                    row.today === "Free" ? "text-[#34D399]" : "text-[#F59E0B]"
                  }`}
                >
                  {row.today}
                </div>
              </div>
              <p className="text-xs text-[#9FB3AA] leading-relaxed">{row.note}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/35 p-4 text-xs text-[#9FB3AA] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong className="text-[#F59E0B]">Real-money fees: not decided yet.</strong>{" "}
          Because no real money moves today, there&apos;s no real fee schedule
          to publish — and we won&apos;t invent one. Naira and dollar amounts
          you see in the demo are just conversions to help you picture the
          value; the demo tokens themselves are worth nothing. Before real
          money is ever accepted, the full fee list will be published on this
          page, and every charge will be shown in plain currency before you
          approve a payment.
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-5 space-y-2 text-sm text-[#9FB3AA] leading-relaxed">
        <h2 className="font-bold text-[#F3F7F5]">Our promise on pricing</h2>
        <p>
          You will always see three things before you confirm: how much
          leaves, how much arrives, and what we kept. If a number on a
          confirmation screen ever surprises you, don&apos;t confirm it — and
          tell us via the{" "}
          <Link href="/support" className="text-[#34D399] font-semibold hover:underline">
            support page
          </Link>
          .
        </p>
      </div>

      <div className="flex flex-wrap gap-3 text-xs">
        <Link href="/rails" className="text-[#34D399] hover:underline font-semibold">
          Send, receive &amp; cash out →
        </Link>
        <Link href="/about" className="text-[#34D399] hover:underline font-semibold">
          About ngPAY Orbit →
        </Link>
      </div>
    </div>
  );
}
