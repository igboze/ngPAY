import Link from "next/link";
import { Shield, AlertTriangle } from "lucide-react";

export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Privacy</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          How your information is handled.
        </h1>
        <p className="text-sm text-[#9FB3AA]">
          Plain-English summary of what stays on your device, what is public on
          Stellar, and what the Telegram bot processes.
        </p>
      </div>

      <div className="glass-panel rounded-2xl p-6 space-y-5 text-sm text-[#9FB3AA] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#10B981]" />
            1. Zero External Database on Testnet
          </h2>
          <p>
            ngPAY Orbit does not run a central user database on Testnet. Payment
            links, split rules, and spending budgets are stored directly on the
            public Stellar Testnet ledger.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">
            2. Public Blockchain Data
          </h2>
          <p>
            Stellar addresses, link titles, split percentages, and transaction
            amounts you submit on-chain are publicly visible on Stellar block
            explorers. Avoid putting private personal details (such as home
            addresses or national ID numbers) into payment link titles.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">
            3. Browser Storage &amp; Telegram Bot
          </h2>
          <p>
            Your preferred currency (<span className="font-mono">NGN</span> /{" "}
            <span className="font-mono">USD</span>), connected wallet address,
            and (if you opt in) your Testnet demo wallet key are saved locally
            in your browser&apos;s <span className="font-mono">localStorage</span>.
            When you message the Telegram bot, your Telegram user ID is used to
            keep your Testnet demo wallet consistent across visits.
          </p>
        </section>
      </div>

      <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/35 p-4 text-xs text-[#9FB3AA] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div>
          <strong className="text-[#F59E0B]">
            [OWNER DECISION: Privacy Contact Email &amp; Data Controller Entity]
          </strong>{" "}
          Update with the final privacy contact address before mainnet launch.
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-xs">
        <Link href="/terms" className="text-[#34D399] hover:underline font-semibold">
          Terms of Use →
        </Link>
        <Link href="/support" className="text-[#34D399] hover:underline font-semibold">
          Support →
        </Link>
      </div>
    </div>
  );
}
