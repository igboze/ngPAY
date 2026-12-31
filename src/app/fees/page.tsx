import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Fees" };
import { Receipt, AlertTriangle } from "lucide-react";

export default function FeesPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Transparent Fees</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          What every transaction costs.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          We show fees in plain currency before you approve any transaction. On
          Stellar Testnet, no real money is ever charged.
        </p>
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="divide-y divide-white/[0.08] text-xs sm:text-sm">
          {[
            {
              item: "Creating a Payment Link (Stellar Testnet)",
              fee: "$0.00 ngPAY fee + ~0.0001 test XLM network fee",
              note: "Testnet only — test XLM has no monetary value, so there is no Naira or dollar equivalent to charge.",
            },
            {
              item: "Paying an Orbit Link & 3-Way Auto-Split",
              fee: "$0.00 ngPAY fee + ~0.0001 test XLM network fee",
              note: "Wallet, Savings, and Spend settle in a single atomic transaction.",
            },
            {
              item: "Creating, Spending, or Pausing a Budget (Orbit Vault)",
              fee: "$0.00 ngPAY fee + ~0.0001 test XLM network fee",
              note: "Paid from the signer's Stellar Testnet account.",
            },
            {
              item: "Mainnet Cash-In / Cash-Out & Cross-Chain Partners",
              fee: "Not yet published (adapter stage — not live)",
              note: "No mainnet partner is contracted yet. If a corridor launches, its fees and FX spread will be shown before you confirm — never after.",
            },
          ].map((row) => (
            <div key={row.item} className="p-5 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-bold text-[#F3F7F5] flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#10B981] shrink-0" />
                  {row.item}
                </div>
                <div className="font-mono text-xs text-[#34D399] font-semibold">
                  {row.fee}
                </div>
              </div>
              <p className="text-xs text-[#9FB3AA] pl-6">{row.note}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/35 p-4 text-xs text-[#9FB3AA] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div>
          <strong className="text-[#F59E0B]">Mainnet fees: not yet published.</strong>{" "}
          This is a Stellar Testnet demo and no real funds move, so there is
          no mainnet fee schedule to quote yet. Fiat amounts shown elsewhere
          in the app are display conversions of test tokens — the test tokens
          themselves have no monetary value. Any future mainnet fees will be
          published on this page before real money is accepted.
        </div>
      </div>

      <div className="flex flex-wrap gap-3 text-xs">
        <Link href="/about" className="text-[#34D399] hover:underline font-semibold">
          About &amp; Custody →
        </Link>
        <Link href="/pay/1001" className="text-[#34D399] hover:underline font-semibold">
          Try the sample checkout (Testnet) →
        </Link>
      </div>
    </div>
  );
}
