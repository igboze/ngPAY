import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck, AlertTriangle, ExternalLink, Lock, HeartHandshake } from "lucide-react";
import { STELLAR_CONFIG, stellarExpertContractUrl } from "@/lib/stellar-config";

export const metadata: Metadata = { title: "About ngPAY Orbit" };

export default function AboutPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">About ngPAY Orbit</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Money that routes itself.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          ngPAY Orbit is for people in Africa who earn from the rest of the
          world — freelancers, remote workers, small teams, families
          supporting each other across borders. Getting paid shouldn&apos;t
          mean waiting days, losing money to unclear fees, then manually
          sorting what&apos;s left into spending, saving and bills.
        </p>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          So we built one payment link that does the sorting for you. Share
          the link, a client pays once, and the money arrives already split
          across your wallet, your savings and your spend money — in the
          proportions you chose. It works on the web app and inside Telegram,
          with the same features in both places.
        </p>
      </div>

      <section className="grid sm:grid-cols-3 gap-3 text-sm">
        {[
          { title: "1. Share one link", desc: "Create a link, choose your split — say 60% wallet, 25% savings, 15% spend — and send it to a client." },
          { title: "2. They pay once", desc: "Your client pays the link and can see exactly what they're paying for before they confirm." },
          { title: "3. It splits itself", desc: "Each share lands where you decided, automatically. Saving happens before spending gets a chance." },
        ].map((s) => (
          <div key={s.title} className="rounded-2xl bg-[#050908]/70 border border-white/[0.08] p-4 space-y-1.5">
            <div className="font-bold text-[#F3F7F5]">{s.title}</div>
            <p className="text-xs text-[#9FB3AA] leading-relaxed">{s.desc}</p>
          </div>
        ))}
      </section>

      <section className="orbit-card rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#F3F7F5] flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#10B981]" />
          Who holds your money?
        </h2>
        <div className="space-y-3 text-sm text-[#9FB3AA] leading-relaxed">
          <p>
            <strong className="text-[#F3F7F5]">With your own wallet, you do.</strong>{" "}
            If you connect your own Stellar wallet (Freighter, LOBSTR, xBull
            and similar), you keep control of your keys. Payments split
            straight to the addresses you chose — we never hold your funds or
            see your recovery phrase.
          </p>
          <p>
            <strong className="text-[#F3F7F5]">Demo wallets are play money.</strong>{" "}
            The demo wallet in your browser and the one in Telegram exist so
            you can practise safely with free test tokens.{" "}
            <strong className="text-[#F59E0B]">Never send real money to a demo wallet.</strong>{" "}
            Each demo wallet is separate, too — what you create in one
            doesn&apos;t appear in the others.
          </p>
          <p>
            <strong className="text-[#F3F7F5]">If this website disappeared tomorrow?</strong>{" "}
            Money in your own wallet would still be yours, recorded on the
            public Stellar network rather than in our private database. Your
            recovery phrase is your key back in — keep it somewhere safe and
            never share it.
          </p>
          <p>
            <strong className="text-[#F3F7F5]">What we can and can&apos;t do:</strong>{" "}
            we run this website and the Telegram bot. We cannot spend from
            your wallet, see or reset your recovery phrase, or undo a
            confirmed payment. We can take the website or bot offline — which
            is exactly why your own-wallet money living outside our systems
            matters.
          </p>
        </div>
      </section>

      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#F3F7F5] flex items-center gap-2">
          <HeartHandshake className="w-5 h-5 text-[#F59E0B]" />
          Where we honestly are today
        </h2>
        <div className="space-y-3 text-sm text-[#9FB3AA] leading-relaxed">
          <p>
            ngPAY Orbit is currently a{" "}
            <strong className="text-[#F59E0B]">
              working demo on Stellar&apos;s test network — no real money is
              accepted, sent or held
            </strong>
            . You can create links, watch payments split, practise cashing
            in and out, and check live exchange rates, all with free demo
            money. Cashing out real money to a bank account is the next big
            step, and it isn&apos;t live yet.
          </p>
          <p>
            Names you may see mentioned for future cash-out partners are
            targets we&apos;d like to work with —{" "}
            <strong className="text-[#F3F7F5]">not contracted partners</strong>,
            and mentioning them isn&apos;t an endorsement by them.
          </p>
          <div className="rounded-xl bg-[#050908] border border-[#F59E0B]/35 p-4 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 font-mono font-bold text-[#F59E0B]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              STILL TO BE PUBLISHED BEFORE REAL MONEY
            </div>
            <p className="text-[#9FB3AA] leading-relaxed">
              Before real money ever moves, we still need to publish: the
              legal company behind ngPAY Orbit, its licensing position, how
              Telegram wallets will be held, and our official web address.
              Until those appear here in plain language, treat this as what
              it is — a demo to learn from, not a licensed money service.
            </p>
          </div>
        </div>
      </section>

      <section className="glass-panel rounded-2xl p-6 space-y-3">
        <h2 className="text-base font-bold text-[#F3F7F5] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#34D399]" />
          Don&apos;t trust us — check for yourself
        </h2>
        <p className="text-sm text-[#9FB3AA] leading-relaxed">
          The three programs that split payments, guard exchange rates and
          enforce budgets are public. Anyone can inspect them:{" "}
          <Link href="/developers" className="text-[#34D399] font-semibold hover:underline">
            see the proof on the developers page
          </Link>
          .
        </p>
        <div className="grid sm:grid-cols-3 gap-3 text-xs font-mono">
          {[
            { name: "Payment splitter", id: STELLAR_CONFIG.contracts.router },
            { name: "Rate guard", id: STELLAR_CONFIG.contracts.oracleGuard },
            { name: "Budget vault", id: STELLAR_CONFIG.contracts.policyVault },
          ].map((c) => (
            <a
              key={c.name}
              href={stellarExpertContractUrl(c.id)}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-[#050908] border border-white/[0.08] p-3 hover:border-[#10B981]/40 transition space-y-1"
            >
              <div className="text-[#9FB3AA]">{c.name}</div>
              <div className="text-[#38BDF8] break-all inline-flex items-center gap-1">
                {c.id.slice(0, 10)}…{c.id.slice(-6)}
                <ExternalLink className="w-3 h-3 shrink-0" />
              </div>
            </a>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-3 text-xs">
        <Link href="/pilot" className="text-[#34D399] hover:underline font-semibold">Join the freelancer pilot →</Link>
        <Link href="/fees" className="text-[#34D399] hover:underline font-semibold">What things cost →</Link>
        <Link href="/support" className="text-[#34D399] hover:underline font-semibold">Get help →</Link>
      </div>
    </div>
  );
}
