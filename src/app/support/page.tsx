import type { Metadata } from "next";
import Link from "next/link";
import { LifeBuoy, Send, ShieldAlert, ExternalLink, ChevronDown } from "lucide-react";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export const metadata: Metadata = { title: "Support & safety" };

const FAQ = [
  {
    q: "Is this real money?",
    a: "No. ngPAY Orbit is currently a demo on Stellar's test network. Everything moves in free play money so you can learn safely. Real-money cash-out to a bank account isn't live yet — joining the pilot is how you hear when it opens.",
  },
  {
    q: "I created a link in the practice chat — why can't I see it in Telegram?",
    a: "While we're in demo, each place has its own demo wallet: the web practice chat, the web app, and Telegram. Links and play money stay in the wallet where you created them. Rates and rules are the same everywhere.",
  },
  {
    q: "Can I undo a payment I sent by mistake?",
    a: "Confirmed payments on Stellar can't be reversed — by you or by us. In the demo it's only play money, so it's a safe place to build the habit: always check the recipient and amount before confirming.",
  },
  {
    q: "Someone messaged me asking for my recovery phrase. Is that you?",
    a: "Never. No one from ngPAY Orbit — team, support, or bot — will ever ask for your recovery phrase or secret key. It's a scam; block and report them. Our only official Telegram handle is shown on this page.",
  },
  {
    q: "How do I delete my pilot signup?",
    a: "Ask through either support route below, from the email address you signed up with, and we'll remove your record. The pilot form never collected payment details or wallet keys.",
  },
  {
    q: "When can I cash out real money to my bank?",
    a: "We don't have a date we can honestly promise yet. The demo shows how it will feel; the real service needs licensed partners and published legal details first. Pilot members hear first.",
  },
];

export default function SupportPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Support &amp; safety</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Need a hand? Start here.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          Stuck paying a link, confused by a demo wallet, or spotted
          something wrong? These are the routes that actually exist today.
          There&apos;s no support email yet — so be wary of anyone claiming
          to email you as ngPAY support.
        </p>
      </div>

      <section className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 p-5 space-y-2">
        <div className="flex items-center gap-2 font-bold text-sm text-[#F59E0B]">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          The one safety rule: we will NEVER ask for your recovery phrase or secret key.
        </div>
        <p className="text-xs sm:text-sm text-[#F3F7F5]/90 leading-relaxed">
          Not the team, not support, not the bot. Anyone who asks is trying
          to steal from you. Our only official Telegram handle is{" "}
          <strong className="font-mono text-[#34D399]">
            @{STELLAR_CONFIG.officialTelegramHandle}
          </strong>{" "}
          — check the spelling before you trust an account.
        </p>
      </section>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-base text-[#F3F7F5]">
            <Send className="w-4 h-4 text-[#10B981]" />
            Chat with the Telegram bot
          </div>
          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            The fastest way to try things: check your demo balance, create a
            payment link, and follow guided help — right inside Telegram.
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
            Report a problem or ask a question
          </div>
          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            Found a bug, have a question, or want your pilot signup deleted?
            Open an issue on our public GitHub — it&apos;s the same place the
            code lives, so nothing gets lost in an inbox.
          </p>
          <a
            href="https://github.com/igboze/ngPAY/issues"
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.16] text-[#F3F7F5] font-bold text-xs inline-flex items-center gap-1.5 transition"
          >
            Ask on GitHub
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="glass-panel rounded-2xl p-5 space-y-3 sm:col-span-2">
          <div className="flex items-center gap-2 font-bold text-base text-[#F3F7F5]">
            <LifeBuoy className="w-4 h-4 text-[#34D399]" />
            Get paid by clients abroad?
          </div>
          <p className="text-xs text-[#9FB3AA] leading-relaxed">
            Join the freelancer pilot: practise with demo money, tell us what
            hurts about getting paid today, and hear first when real-money
            cash-out opens.
          </p>
          <Link
            href="/pilot"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.16] text-[#F3F7F5] font-bold text-xs inline-flex items-center gap-1.5 transition"
          >
            Join the pilot
          </Link>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[#F3F7F5]">Common questions</h2>
        <div className="glass-panel rounded-2xl divide-y divide-white/[0.08]">
          {FAQ.map((item) => (
            <details key={item.q} className="group px-5 py-1">
              <summary className="list-none cursor-pointer min-h-[48px] flex items-center justify-between gap-3 text-sm font-semibold text-[#F3F7F5]">
                {item.q}
                <ChevronDown className="w-4 h-4 shrink-0 text-[#9FB3AA] transition-transform group-open:rotate-180" />
              </summary>
              <p className="pb-4 text-sm text-[#9FB3AA] leading-relaxed">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-4 text-xs">
        <Link href="/about" className="text-[#34D399] hover:underline font-semibold">About ngPAY Orbit →</Link>
        <Link href="/telegram" className="text-[#34D399] hover:underline font-semibold">ngPAY on Telegram →</Link>
        <Link href="/fees" className="text-[#34D399] hover:underline font-semibold">What things cost →</Link>
      </div>
    </div>
  );
}
