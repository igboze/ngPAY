import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy" };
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
          Stellar, what the pilot form stores, and what the Telegram bot
          processes.
        </p>
      </div>

      <div className="glass-panel rounded-2xl p-6 space-y-5 text-sm text-[#9FB3AA] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#10B981]" />
            1. Financial state on-chain — with one exception
          </h2>
          <p>
            Payment links, split rules, and spending budgets are stored
            directly on the public Stellar Testnet ledger, not in a private
            ngPAY database. The one exception is the freelancer pilot signup
            form, described next — so &ldquo;zero database&rdquo; would not be
            an honest description of the whole product.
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
            3. Pilot Signup Storage (Cloudflare KV)
          </h2>
          <p>
            If you join the freelancer pilot, the details you submit — name,
            email, country, main work, how clients pay you today, and
            optionally your income band and a short note, plus your consent
            and the signup time — are stored in a Cloudflare KV namespace
            (the <span className="font-mono">AGENT_STORE</span> binding) so we
            can email you before your cohort opens. No payment data and no
            wallet keys are collected by that form.
          </p>
          <p>
            Retention: no automatic expiry is set on those records, so they
            are kept while the pilot list is active. To have your pilot
            signup deleted, ask through the{" "}
            <Link href="/support" className="text-[#34D399] font-semibold hover:underline">
              support page
            </Link>{" "}
            (Telegram bot or GitHub issues) from the email you signed up with,
            and the record will be removed.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">
            4. Browser Storage &amp; Telegram Bot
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
            Privacy contact &amp; data controller: not yet published.
          </strong>{" "}
          No privacy contact email or operating entity is published yet —
          this is a Stellar Testnet demo and no real funds move. Until one
          is, use the{" "}
          <Link href="/support" className="text-[#34D399] font-semibold hover:underline">
            support routes
          </Link>{" "}
          for privacy questions and pilot-signup deletion.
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
