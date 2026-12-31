import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

export const metadata: Metadata = { title: "Privacy — what we keep and why" };

const SHORT_VERSION = [
  "Your payment links, splits and budgets live on the public Stellar test network — anyone can see them, so don't put private details in link titles.",
  "The only form that stores your personal details is the freelancer pilot signup, and only so we can email you about the pilot.",
  "Your browser remembers small things like your preferred currency, on your device only.",
  "Messaging the Telegram bot means Telegram sees those messages, and we use your Telegram ID to keep your demo wallet consistent.",
  "We never ask for your recovery phrase or secret key. Anyone who does is a scammer.",
];

export default function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-7">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Privacy</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          What we keep, and why.
        </h1>
        <p className="text-sm text-[#9FB3AA] leading-relaxed">
          The short version first — then the detail, including the one place
          we store personal information.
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
        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">1. Payment activity is public</h2>
          <p>
            Payment links, split percentages, budgets and transaction amounts
            are recorded on the public Stellar test network, not in a private
            ngPAY database. That means anyone can look them up on a public
            explorer. It&apos;s great for proving a payment happened — and a
            good reason never to put your home address, ID number or other
            private details in a payment link title.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">2. The pilot signup form</h2>
          <p>
            If you join the freelancer pilot, we store what you submit —
            name, email, country, your main work, how clients pay you today,
            and optionally an income band and a short note, plus your consent
            and signup time. It&apos;s kept with our hosting provider
            (Cloudflare) and used only to email you about the pilot. The form
            never collects payment details or wallet keys.
          </p>
          <p>
            There&apos;s no automatic expiry, so records are kept while the
            pilot list is active. Want yours deleted? Ask through the{" "}
            <Link href="/support" className="text-[#34D399] font-semibold hover:underline">
              support page
            </Link>{" "}
            from the email you signed up with, and we&apos;ll remove it.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">3. Saved in your browser</h2>
          <p>
            Your preferred currency, your connected wallet address, and — only
            if you opt in — your demo wallet key are saved in your own
            browser, on your device. Clearing your browser data removes them.
            Because the demo key sits in your browser, treat that demo wallet
            as play money only.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="font-bold text-[#F3F7F5]">4. Using Telegram</h2>
          <p>
            When you message our Telegram bot, Telegram processes those
            messages under its own privacy policy. We use your Telegram user
            ID so your demo wallet is the same each time you come back. The
            bot will never ask for your recovery phrase or secret key.
          </p>
        </section>
      </div>

      <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/35 p-4 text-xs text-[#9FB3AA] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <strong className="text-[#F59E0B]">Still to be published:</strong>{" "}
          a dedicated privacy contact and the legal company responsible for
          your data. Those are owner decisions that must be in place before
          any real-money service. Until then, use the{" "}
          <Link href="/support" className="text-[#34D399] font-semibold hover:underline">
            support routes
          </Link>{" "}
          for privacy questions and pilot-signup deletion.
        </div>
      </div>

      <div className="flex flex-wrap gap-4 text-xs">
        <Link href="/terms" className="text-[#34D399] hover:underline font-semibold">Terms, plainly →</Link>
        <Link href="/support" className="text-[#34D399] hover:underline font-semibold">Get help →</Link>
      </div>
    </div>
  );
}
