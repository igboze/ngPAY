import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

export const metadata: Metadata = { title: "Terms — the plain-English version" };

const SHORT_VERSION = [
  "This is a demo. It runs on Stellar's test network with free play money that has no cash value and can't be exchanged for naira or dollars.",
  "Never send real money to a demo wallet, and never share your recovery phrase or secret key with anyone — including anyone claiming to be us.",
  "The savings pocket simply sets money aside in a wallet you chose. We don't promise interest, returns, or any exchange rate.",
  "Confirmed payments can't be undone. Always check the recipient and amount before you confirm.",
  "Real-money services aren't live yet, and the legal details behind them aren't published yet (listed below). Don't treat this demo as a licensed money service.",
];

const SECTIONS = [
  {
    title: "1. A demo, using play money",
    body: "ngPAY Orbit currently runs only on the public Stellar test network. Everything you see — test tokens, demo dollars, balances converted into naira or dollars for display — is for learning and testing. None of it can be redeemed for real currency.",
  },
  {
    title: "2. Your wallet, your responsibility",
    body: "If you connect your own wallet, you control it and you're responsible for keeping your recovery phrase safe. We can't see it, reset it, or recover it for you. Demo wallets are for practice only and may be reset; treat anything in them as play money.",
  },
  {
    title: "3. Payments can't be reversed",
    body: "Once a payment is confirmed on the Stellar network, it can't be undone — by you or by us. Check the link, the recipient and the amount carefully before confirming, in the web app or in Telegram.",
  },
  {
    title: "4. No promises of profit",
    body: "The savings share of a split goes to a wallet you chose. ngPAY Orbit does not promise or guarantee interest, yield, investment returns, or a particular exchange rate. Rates shown are live market information, not a guarantee of what a future real-money service would offer.",
  },
  {
    title: "5. Use it fairly",
    body: "Don't use ngPAY Orbit to mislead people — for example, presenting demo payments as real ones, or impersonating ngPAY Orbit or its team. We may switch off demo access that is being abused.",
  },
  {
    title: "6. Things will change",
    body: "This is early software. Features may change, pause, or be removed while we build toward a real-money service. When real money is involved, new terms will be published here first, in the same plain language.",
  },
];

export default function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Terms of use</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          The rules, in plain English.
        </h1>
        <p className="text-sm text-[#9FB3AA] leading-relaxed">
          No legalese ambush. Here&apos;s the short version first, then the
          same points in a little more detail.
        </p>
      </div>

      <section className="orbit-card rounded-2xl p-6 space-y-3">
        <h2 className="font-bold text-[#F3F7F5]">The short version</h2>
        <ul className="space-y-2.5 text-sm text-[#9FB3AA] leading-relaxed">
          {SHORT_VERSION.map((line) => (
            <li key={line} className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="glass-panel rounded-2xl p-6 space-y-5 text-sm text-[#9FB3AA] leading-relaxed">
        {SECTIONS.map((s) => (
          <section key={s.title} className="space-y-1.5">
            <h2 className="font-bold text-[#F3F7F5]">{s.title}</h2>
            <p>{s.body}</p>
          </section>
        ))}
      </div>

      <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/35 p-4 text-xs text-[#9FB3AA] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div className="space-y-1.5 leading-relaxed">
          <strong className="text-[#F59E0B]">Still to be decided and published</strong>
          <p>
            These are owner decisions that must be made before any real-money
            service launches, and we&apos;d rather list them openly than hide
            them in fine print: the legal company operating ngPAY Orbit, its
            licensing/regulatory position, which country&apos;s law governs
            the service, how Telegram wallets will be held, and the official
            support contact. Until they&apos;re published here, this remains a
            test-network demo where no real funds are accepted, sent or held.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-xs">
        <Link href="/privacy" className="text-[#34D399] hover:underline font-semibold">Privacy, plainly →</Link>
        <Link href="/about" className="text-[#34D399] hover:underline font-semibold">About ngPAY Orbit →</Link>
        <Link href="/support" className="text-[#34D399] hover:underline font-semibold">Get help →</Link>
      </div>
    </div>
  );
}
