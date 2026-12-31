"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  Play,
  Send,
  ShieldCheck,
  Split,
  TriangleAlert,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { shortenStellar } from "@/lib/format";

interface LinkSummary {
  linkId: string;
  title: string;
  active: boolean;
  asset: string;
  assetIsXlmSac: boolean;
  muxedAddress: string;
  routerContractId: string;
  splitBps: { wallet: number; savings: number; spend: number };
  destinations: { wallet: string; savings: string; spend: string };
}

interface Readiness {
  ok: boolean;
  amountXlm?: number;
  link?: LinkSummary;
  ready?: boolean;
  note?: string;
  error?: string;
  nextStep?: string;
}

interface SplitLeg {
  xlm: number;
  bps: number;
  destination: string;
  explorerUrl: string;
  balanceBeforeXlm: number | null;
  balanceAfterXlm: number | null;
}

interface DemoResult {
  ok: true;
  executed: true;
  amountXlm: number;
  payer: string;
  payerLabel: string;
  link: LinkSummary;
  tx: { hash: string; explorerUrl: string; confirmed: boolean; ledger: number | null };
  split: { wallet: SplitLeg; savings: SplitLeg; spend: SplitLeg };
}

interface DemoError {
  ok: false;
  executed: false;
  code?: string;
  error: string;
  nextStep?: string;
  tx?: { hash: string; explorerUrl: string; confirmed: boolean };
}

const fmtXlm = (n: number | null) =>
  n === null ? "—" : `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })} XLM`;

export default function JudgePage() {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<DemoResult | null>(null);
  const [error, setError] = useState<DemoError | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetch("/api/judge-demo")
      .then((r) => r.json())
      .then(setReadiness)
      .catch(() =>
        setReadiness({
          ok: false,
          error: "Couldn't reach the demo service to read the seeded link.",
          nextStep: "You can still try the run — or refresh in a few seconds.",
        })
      );
  }, []);

  const run = useCallback(async () => {
    setRunning(true);
    setResult(null);
    setError(null);
    setElapsed(0);
    const started = Date.now();
    timer.current = setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      500
    );
    try {
      const res = await fetch("/api/judge-demo", { method: "POST" });
      const data = (await res.json()) as DemoResult | DemoError;
      if (data.ok && data.executed) {
        setResult(data);
      } else {
        setError(data as DemoError);
      }
    } catch {
      setError({
        ok: false,
        executed: false,
        error: "The demo request didn't complete — the network dropped it.",
        nextStep:
          "No split is claimed. Check your connection and run it again.",
      });
    } finally {
      if (timer.current) clearInterval(timer.current);
      setRunning(false);
    }
  }, []);

  const link = readiness?.link;
  const amount = readiness?.amountXlm ?? 10;
  const walletPct = link ? link.splitBps.wallet / 100 : 60;
  const savingsPct = link ? link.splitBps.savings / 100 : 25;
  const spendPct = link ? link.splitBps.spend / 100 : 15;

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-3xl glass-panel p-5 sm:p-10">
        <div className="relative space-y-5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono-label text-[#34D399]">
              See it work
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B] font-mono text-[11px] tracking-[0.08em]">
              DEMO MONEY — NOTHING REAL AT RISK
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[#F3F7F5]">
            See it work{" "}
            <span className="text-[#10B981]">in 10 seconds.</span>
          </h1>

          <p className="text-[#9FB3AA] text-sm sm:text-lg leading-relaxed">
            Press one button. We send a demo payment to a payment link —
            the kind a freelancer would share with a client — and you watch
            it arrive already divided across{" "}
            <strong className="text-[#F3F7F5]">wallet, savings, and spend</strong>.
            No sign-up, no wallet to connect, no real money. Just the idea,
            working in front of you.
          </p>

          <ol className="grid sm:grid-cols-3 gap-3 text-sm">
            {[
              {
                n: "01",
                title: "You press the button",
                desc: "That's it. No account, no setup — we handle the demo payment for you.",
              },
              {
                n: "02",
                title: "A payment arrives",
                desc: `We send ${amount} demo tokens to the link, like a client paying an invoice.`,
              },
              {
                n: "03",
                title: "It splits itself",
                desc: "Wallet, savings and spend each get their share automatically — no manual sorting afterwards.",
              },
            ].map((s) => (
              <li
                key={s.n}
                className="rounded-2xl bg-[#050908]/70 border border-white/[0.08] p-4 space-y-1.5"
              >
                <div className="mono-label text-[#34D399]">{s.n}</div>
                <div className="font-bold text-[#F3F7F5]">{s.title}</div>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">{s.desc}</p>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={run}
              disabled={running}
              className="w-full sm:w-auto min-h-[52px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-60 text-[#050908] font-bold text-base transition cursor-pointer"
            >
              {running ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Sending your demo payment… {elapsed}s
                </>
              ) : (
                <>
                  <Play className="w-5 h-5" strokeWidth={2} />
                  Watch it split itself
                </>
              )}
            </button>
            <Link
              href="/pay/1001"
              className="min-h-[52px] inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] text-[#F3F7F5] font-semibold text-sm transition"
            >
              See what a client sees when paying <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <p className="text-xs text-[#9FB3AA]" aria-live="polite">
            {running
              ? "Your demo payment is on its way — we only celebrate once it's confirmed."
              : "It uses free demo money on Stellar's test network. Confirmation can take a few extra seconds — stay on this page and watch it land."}
          </p>

          {link && (
            <div className="orbit-card rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="mono-label text-[#34D399]">
                    The demo payment link
                  </div>
                  <div className="text-xl font-extrabold text-[#F3F7F5] mt-1">
                    {link.title}
                  </div>
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-[#9FB3AA] min-h-[44px] flex items-center">
                      Link address (for the curious)
                    </summary>
                    <div className="font-mono text-xs text-[#9FB3AA] break-all">
                      {link.muxedAddress}
                    </div>
                  </details>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] shrink-0 border ${
                    readiness?.ready
                      ? "bg-[#10B981]/15 border-[#10B981]/40 text-[#34D399]"
                      : "bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#F59E0B]"
                  }`}
                >
                  {readiness?.ready
                    ? "READY"
                    : "CHECKING"}
                </span>
              </div>
              <SplitBar
                walletPct={walletPct}
                yieldPct={savingsPct}
                spendPct={spendPct}
                amounts={{
                  wallet: fmtXlm((amount * walletPct) / 100),
                  yield: fmtXlm((amount * savingsPct) / 100),
                  spend: fmtXlm((amount * spendPct) / 100),
                }}
              />
              <p className="text-xs text-[#9FB3AA] flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" />
                <span>
                  The savings share goes to a savings wallet the freelancer
                  chose. No interest is promised — it&apos;s simply set aside
                  automatically.
                </span>
              </p>
            </div>
          )}

          {readiness && !readiness.ok && (
            <p role="status" className="text-sm text-[#F59E0B] flex items-start gap-2">
              <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {readiness.error} {readiness.nextStep}
              </span>
            </p>
          )}

        </div>
      </section>

      {error && (
        <section aria-live="polite" className="glass-panel rounded-2xl p-5 sm:p-6 space-y-3 border-[#F59E0B]/30">
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="font-bold text-[#F3F7F5]">
                The split did not go through
              </h2>
              <p className="text-sm text-[#9FB3AA]">{error.error}</p>
              {error.nextStep && (
                <p className="text-sm text-[#9FB3AA]">{error.nextStep}</p>
              )}
            </div>
          </div>
          {error.code && (
            <details className="text-xs text-[#9FB3AA]">
              <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold text-[#F3F7F5]">
                Technical details
              </summary>
              <p className="font-mono pb-1">Error code: {error.code}</p>
            </details>
          )}
          {error.tx && (
            <a
              href={error.tx.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-[#38BDF8] hover:underline inline-flex items-center gap-1 break-all"
            >
              {error.tx.hash} <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          )}
          <button
            type="button"
            onClick={run}
            disabled={running}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#10B981] text-[#050908] font-bold text-sm cursor-pointer disabled:opacity-60"
          >
            Try again
          </button>
        </section>
      )}

      {result && (
        <section aria-live="polite" className="orbit-card rounded-3xl p-5 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="mono-label text-[#34D399] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Done — it really happened (demo network)
                {result.tx.ledger ? ` · ledger ${result.tx.ledger}` : ""}
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#F3F7F5]">
                {fmtXlm(result.amountXlm)} arrived already split.
              </h2>
              <p className="text-sm text-[#9FB3AA]">
                In plain terms: one payment of {fmtXlm(result.amountXlm)} of
                free test money arrived, and instead of landing in one place
                it was automatically divided — {fmtXlm(result.split.wallet.xlm)}{" "}
                to Wallet, {fmtXlm(result.split.savings.xlm)} to Savings, and{" "}
                {fmtXlm(result.split.spend.xlm)} to Spend — in a single
                transaction, with no manual sorting afterwards.
              </p>
              <p className="text-sm text-[#9FB3AA]">
                Don&apos;t take our word for it — the public record below
                shows exactly what moved.
              </p>
            </div>
            <a
              href={result.tx.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2.5 rounded-xl bg-[#050908]/80 border border-[#38BDF8]/40 text-[#38BDF8] font-mono text-xs inline-flex items-center gap-1.5 hover:underline shrink-0"
            >
              Tx {shortenStellar(result.tx.hash, 6)}
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <SplitBar
            walletPct={result.split.wallet.bps / 100}
            yieldPct={result.split.savings.bps / 100}
            spendPct={result.split.spend.bps / 100}
            amounts={{
              wallet: fmtXlm(result.split.wallet.xlm),
              yield: fmtXlm(result.split.savings.xlm),
              spend: fmtXlm(result.split.spend.xlm),
            }}
          />

          <div className="overflow-x-auto rounded-2xl border border-white/[0.08]">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="bg-[#050908]/80 text-left">
                  {["Pocket", "Received", "Destination", "Balance before", "Balance after"].map(
                    (h) => (
                      <th
                        key={h}
                        className="px-4 py-3 mono-label text-[#9FB3AA] font-medium"
                      >
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {(
                  [
                    ["Wallet", result.split.wallet],
                    ["Savings (no yield promised)", result.split.savings],
                    ["Spend", result.split.spend],
                  ] as const
                ).map(([label, leg]) => (
                  <tr key={label} className="bg-[#0B1210]/60">
                    <td className="px-4 py-3 font-semibold text-[#F3F7F5]">
                      {label}
                      <span className="font-mono text-xs text-[#9FB3AA]">
                        {" "}
                        · {leg.bps / 100}%
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#34D399]">
                      +{fmtXlm(leg.xlm)}
                    </td>
                    <td className="px-4 py-3">
                      <a
                        href={leg.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-xs text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                      >
                        {shortenStellar(leg.destination, 6)}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#9FB3AA]">
                      {fmtXlm(leg.balanceBeforeXlm)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#F3F7F5]">
                      {fmtXlm(leg.balanceAfterXlm)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[#9FB3AA]">
            Balances can lag a few seconds behind; the split amounts come
            straight from the confirmed transaction. Demo payer:{" "}
            <span className="font-mono">{shortenStellar(result.payer, 6)}</span>{" "}
            — {result.payerLabel}.
          </p>
          <button
            type="button"
            onClick={run}
            disabled={running}
            className="min-h-[48px] inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-60 text-[#050908] font-bold text-sm cursor-pointer transition"
          >
            <Play className="w-4 h-4" strokeWidth={2} />
            Run it again
          </button>
        </section>
      )}

      <section className="grid md:grid-cols-3 gap-4">
        {[
          {
            icon: Split,
            title: "Make one of your own",
            desc: "Create a payment link with your own split and share it — clients pay once, and your income sorts itself.",
            cta: "Create a payment link",
            href: "/links",
          },
          {
            icon: Send,
            title: "Or use it in Telegram",
            desc: "Everything works inside Telegram too — same features as the web app, right where you already chat.",
            cta: "See ngPAY on Telegram",
            href: "/telegram",
          },
          {
            icon: ShieldCheck,
            title: "Want the technical proof?",
            desc: "Contracts, addresses, transaction records and the agent-payment layer — all in one place for developers and judges.",
            cta: "Open the developers page",
            href: "/developers",
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.title}
              href={card.href}
              className="group glass-panel rounded-2xl p-5 flex flex-col justify-between gap-5 hover:border-[#10B981]/40 transition"
            >
              <div className="space-y-3">
                <Icon className="w-5 h-5 text-[#10B981]" strokeWidth={1.75} />
                <h3 className="text-lg font-bold text-[#F3F7F5] group-hover:text-[#34D399] transition">
                  {card.title}
                </h3>
                <p className="text-sm text-[#9FB3AA] leading-relaxed">
                  {card.desc}
                </p>
              </div>
              <span className="text-xs font-semibold text-[#F3F7F5] inline-flex items-center gap-1">
                {card.cta} <ArrowRight className="w-3.5 h-3.5 text-[#10B981]" />
              </span>
            </Link>
          );
        })}
      </section>

      <p className="text-xs text-[#9FB3AA]">
        The honest limits: this demo uses free test money, real-money
        cash-out isn&apos;t live yet, and the savings pocket earns no
        interest today. Get paid by clients abroad?{" "}
        <Link href="/pilot" className="text-[#34D399] hover:underline font-semibold">
          Join the pilot — we&apos;d love your feedback
        </Link>
        .
      </p>
    </div>
  );
}
