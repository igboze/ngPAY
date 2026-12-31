import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Terms of Use" };
import { FileText, AlertTriangle } from "lucide-react";

export default function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Terms of Use</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          ngPAY Orbit Testnet Terms
        </h1>
        <p className="text-sm text-[#9FB3AA]">
          Testnet demo terms. The operating entity and governing law are not
          yet published — this is a Stellar Testnet demo and no real funds
          move.
        </p>
      </div>

      <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/35 p-4 text-xs text-[#9FB3AA] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <strong className="text-[#F59E0B]">Not yet published</strong>
          <p>
            The operator legal entity, governing law, and licensing statement
            are not yet published. Until they are, do not treat this demo as a
            licensed financial service: it runs on Stellar Testnet only and no
            real funds are accepted, transmitted, or custodied.
          </p>
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-6 space-y-5 text-sm text-[#9FB3AA] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#10B981]" />
            1. Testnet-Only Demonstration Software
          </h2>
          <p>
            ngPAY Orbit currently runs exclusively on the public Stellar Testnet
            network. Tokens displayed on this platform (including test XLM and
            test anchor assets) have zero monetary value and cannot be redeemed
            for real Naira, US dollars, or any fiat currency.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">
            2. No Yield or Return Guarantees
          </h2>
          <p>
            The &ldquo;Savings&rdquo; pocket on an Orbit Link routes incoming
            payments to a wallet address selected by the user. ngPAY Orbit does
            not promise or guarantee any interest rate, yield, or exchange rate.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">
            3. Wallet Responsibility &amp; Irreversible Ledger Transactions
          </h2>
          <p>
            Blockchain transactions confirmed on Stellar cannot be reversed.
            Always verify the recipient address, amount, and network before
            confirming any transaction in your wallet or Telegram.
          </p>
        </section>
      </div>

      <div className="flex flex-wrap gap-4 text-xs">
        <Link href="/privacy" className="text-[#34D399] hover:underline font-semibold">
          Privacy Policy →
        </Link>
        <Link href="/about" className="text-[#34D399] hover:underline font-semibold">
          About &amp; Custody →
        </Link>
      </div>
    </div>
  );
}
