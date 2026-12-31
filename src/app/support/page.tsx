import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Support & Safety" };
import { LifeBuoy, Send, ShieldAlert, ExternalLink } from "lucide-react";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export default function SupportPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Support &amp; Safety</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Get help — and stay safe from scammers.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          Need help paying a link, connecting a wallet, or reporting an issue?
          These are the routes that actually exist today — there is no
          published support email yet, so be wary of anyone claiming one.
        </p>
      </div>

      {/* Anti-Phishing Safety Card */}
      <section className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 p-5 space-y-2">
        <div className="flex items-center gap-2 font-bold text-sm text-[#F59E0B]">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          Security Rule: We will NEVER ask for your recovery phrase or secret key.
        </div>
        <p className="text-xs sm:text-sm text-[#F3F7F5]/90 leading-relaxed">
          No ngPAY Orbit team member, support agent, or Telegram bot will ever
          ask you for your 12/24-word wallet recovery phrase or Stellar secret
          key (<span className="font-mono">S...</span>). Always verify the
          official Telegram handle is{" "}
          <strong className="font-mono text-[#34D399]">
            @{STELLAR_CONFIG.officialTelegramHandle}
          </strong>
          .
        </p>
      </section>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-base text-[#F3F7F5]">
            <Send className="w-4 h-4 text-[#10B981]" />
            Official Telegram Bot
          </div>
          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            Use the official bot for balances, payment links, and guided help
            directly inside Telegram.
          </p>
          <a
            href={`https://t.me/${STELLAR_CONFIG.officialTelegramHandle}`}
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs inline-flex items-center gap-1.5 transition"
          >
            Open @{STELLAR_CONFIG.officialTelegramHandle}
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-base text-[#F3F7F5]">
            <LifeBuoy className="w-4 h-4 text-[#F59E0B]" />
            Report an Issue or Ask a Question
          </div>
          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            The code is public: open an issue on GitHub for bugs, questions,
            and pilot-signup deletion requests. No support email is published
            yet — this is a Stellar Testnet demo and no real funds move — so
            anyone emailing you as &ldquo;ngPAY support&rdquo; is not us.
          </p>
          <a
            href="https://github.com/igboze/ngPAY/issues"
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.16] text-[#F3F7F5] font-bold text-xs inline-flex items-center gap-1.5 transition"
          >
            GitHub issues
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-base text-[#F3F7F5]">
            <LifeBuoy className="w-4 h-4 text-[#34D399]" />
            Freelancer Pilot
          </div>
          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            Getting paid by clients abroad? Join the pilot list and we will
            email you before your cohort opens. Cohorts start on Stellar
            Testnet; real-money cash-out is not live yet.
          </p>
          <Link
            href="/pilot"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.16] text-[#F3F7F5] font-bold text-xs inline-flex items-center gap-1.5 transition"
          >
            Join the pilot list
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-xs">
        <Link href="/about" className="text-[#34D399] hover:underline font-semibold">
          About &amp; Custody →
        </Link>
        <Link href="/telegram" className="text-[#34D399] hover:underline font-semibold">
          Telegram Bot Guide →
        </Link>
      </div>
    </div>
  );
}
