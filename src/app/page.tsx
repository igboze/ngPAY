"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Link2,
  ShieldCheck,
  Globe,
  Send,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  ChevronDown,
  Split,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { formatNgn, formatUsd, fromStroops, shortenStellar, bpsPlain } from "@/lib/format";
import { stellarExpertContractUrl, stellarExpertTxUrl } from "@/lib/stellar-config";

interface HealthResponse {
  latestLedger: { sequence: number; protocolVersion: number } | null;
  contracts: {
    router: string;
    oracleGuard: string;
    policyVault: string;
  };
}

interface OracleResponse {
  fx: {
    ngnPerUsd: number;
    eurUsd: number | null;
    gbpUsd: number | null;
    source: string;
  };
  crypto: {
    xlmUsd: number | null;
  };
  guardedOnChain?: {
    xlmGuard?: { spread_bps?: number } | null;
    eurGuard?: { spread_bps?: number } | null;
  };
}

interface RouterEvent {
  id: string;
  ledger: number;
  txHash: string;
  topics: unknown[];
  value?: Record<string, unknown> | null;
}

interface RouterResponse {
  stats: {
    total_links: string;
    total_deposits: string;
    total_volume: string;
  };
  events: RouterEvent[];
}

function describeReceipt(ev: RouterEvent): string {
  const v = ev.value && typeof ev.value === "object" ? ev.value : null;
  if (!v) return "On-chain payment event";
  if ("total_amount" in v) {
    const total = fromStroops(String(v.total_amount)).toFixed(1);
    const w = fromStroops(String(v.to_wallet || "0")).toFixed(1);
    const y = fromStroops(String(v.to_yield || "0")).toFixed(1);
    const s = fromStroops(String(v.to_spend || "0")).toFixed(1);
    return `Paid ${total} XLM — routed ${w} Wallet · ${y} Savings · ${s} Spend`;
  }
  if ("target_amount" in v) {
    return `Created Orbit Link — split ${Number(v.split_wallet_bps || 0) / 100}% / ${Number(v.split_yield_bps || 0) / 100}% / ${Number(v.split_spend_bps || 0) / 100}%`;
  }
  return "Verified Stellar ledger update";
}

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [oracles, setOracles] = useState<OracleResponse | null>(null);
  const [routerData, setRouterData] = useState<RouterResponse | null>(null);
  const [previewUsd, setPreviewUsd] = useState(500);

  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => {});
    fetch("/api/oracles").then((r) => r.json()).then(setOracles).catch(() => {});
    fetch("/api/router").then((r) => r.json()).then(setRouterData).catch(() => {});
  }, []);

  const ngnRate = oracles?.fx?.ngnPerUsd ?? 1400;
  const xlmSpread = oracles?.guardedOnChain?.xlmGuard?.spread_bps;
  const ngnTotal = previewUsd * ngnRate;

  return (
    <div className="space-y-10">
      {/* User-Centric Hero with Orbit Rings Backdrop */}
      <section className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-10">
        {/* Subtle concentric orbit rings + one Solar Amber satellite dot (BRAND.md §5) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 600"
          className="pointer-events-none absolute -right-24 -top-24 w-[440px] h-[440px] opacity-30"
        >
          <circle
            cx="300"
            cy="300"
            r="120"
            fill="none"
            stroke="#10B981"
            strokeOpacity="0.35"
            strokeWidth="1"
          />
          <circle
            cx="300"
            cy="300"
            r="195"
            fill="none"
            stroke="#34D399"
            strokeOpacity="0.22"
            strokeWidth="1"
          />
          <circle
            cx="300"
            cy="300"
            r="270"
            fill="none"
            stroke="#F3F7F5"
            strokeOpacity="0.1"
            strokeWidth="1"
          />
          <circle cx="438" cy="162" r="7" fill="#F59E0B" />
        </svg>

        <div className="relative grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0B1210] border border-[#10B981]/30 text-[#34D399] mono-label">
              <span>Live on Stellar Testnet</span>
              <span className="text-white/20">·</span>
              <span className="text-[#F3F7F5]">Web + Telegram</span>
            </div>

            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.06] text-[#F3F7F5]">
              Money that routes itself.{" "}
              <span className="text-[#10B981]">One link.</span>{" "}
              <span className="text-[#F59E0B]">Every destination.</span>
            </h1>

            <p className="text-[#9FB3AA] text-base sm:text-lg max-w-2xl leading-relaxed">
              Share one payment link with any client or family member abroad.
              Every incoming dollar splits automatically across your{" "}
              <strong className="text-[#F3F7F5]">wallet (spendable), savings, and spend</strong>{" "}
              — with safety-checked Naira exchange rates, budgeted family allowances, and
              identical access on the{" "}
              <strong className="text-[#F3F7F5]">
                Web App and Telegram (Bot + Mini App)
              </strong>
              .
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/links"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-sm transition"
              >
                <Link2 className="w-4 h-4" strokeWidth={2} />
                Create a Payment Link
              </Link>
              <Link
                href="/vault"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] text-[#F3F7F5] font-semibold text-sm transition"
              >
                <ShieldCheck className="w-4 h-4 text-[#34D399]" strokeWidth={1.75} />
                Set Family / Team Budget
              </Link>
              <Link
                href="/telegram"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] font-semibold text-sm transition"
              >
                <Send className="w-4 h-4 text-[#F59E0B]" strokeWidth={1.75} />
                Open in Telegram
              </Link>
            </div>
          </div>

          {/* Interactive User Outcome Preview Card */}
          <div className="lg:col-span-5">
            <div className="orbit-card rounded-2xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="mono-label text-[#34D399]">
                    Live exchange rate · USD / NGN (safety-checked)
                  </div>
                  <div className="text-3xl font-extrabold font-mono text-[#F3F7F5] mt-1">
                    {formatNgn(ngnRate)}
                    <span className="text-xs text-[#9FB3AA] font-normal">
                      {" "}
                      / $1 USD
                    </span>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-[#050908]/70 border border-[#10B981]/30 text-[#34D399] font-mono text-[11px]">
                  {xlmSpread !== undefined ? bpsPlain(xlmSpread).toUpperCase() : "RATE SAFETY CHECK ON"}
                </span>
              </div>

              {/* Interactive Incoming Payment Simulator */}
              <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="preview-usd"
                    className="text-xs text-[#9FB3AA]"
                  >
                    When a client pays you
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[100, 500, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setPreviewUsd(amt)}
                        className={`px-2 py-1 rounded-lg font-mono text-[11px] cursor-pointer transition ${
                          previewUsd === amt
                            ? "bg-[#10B981] text-[#050908] font-bold"
                            : "bg-[#050908]/70 text-[#9FB3AA] hover:text-[#F3F7F5]"
                        }`}
                      >
                        ${amt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-baseline justify-between font-mono">
                  <span className="text-xl font-bold text-[#F3F7F5]">
                    {formatUsd(previewUsd, 0)}
                  </span>
                  <span className="text-xs text-[#F59E0B]">
                    ≈ {formatNgn(ngnTotal)}
                  </span>
                </div>

                <SplitBar
                  walletPct={60}
                  yieldPct={25}
                  spendPct={15}
                  amounts={{
                    wallet: formatUsd(previewUsd * 0.6, 0),
                    yield: formatUsd(previewUsd * 0.25, 0),
                    spend: formatUsd(previewUsd * 0.15, 0),
                  }}
                />
              </div>

              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between text-xs">
                <Link
                  href="/pay/1001"
                  className="text-[#34D399] hover:text-[#10B981] font-semibold inline-flex items-center gap-1"
                >
                  Try the test checkout #1001 <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <span className="font-mono text-[11px] text-[#9FB3AA]">
                  {routerData ? `${routerData.stats?.total_deposits ?? 0} TEST SPLITS SETTLED` : "LOADING TESTNET ACTIVITY…"}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Four Plain-English User Outcomes (Route · Split · Guard · Prove) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">What You Can Do Today</div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F3F7F5] mt-1">
              Built for how cross-border money actually moves
            </h2>
          </div>
          <p className="text-xs font-mono text-[#9FB3AA]">
            SAME ACTIONS ON WEB &amp; TELEGRAM
          </p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              pillar: "01 · ROUTE",
              title: "Orbit Links",
              status: "LIVE ON TESTNET",
              statusTone: "emerald",
              desc: "Share one payment link or QR code. Clients pay once — funds settle straight to your rules without manual forwarding.",
              cta: "Create a link",
              href: "/links",
              icon: Link2,
            },
            {
              pillar: "02 · SPLIT",
              title: "Automatic 3-Way Split",
              status: "LIVE ON TESTNET",
              statusTone: "emerald",
              desc: "Every invoice or diaspora transfer divides instantly into wallet, savings, and spend destinations in one settlement.",
              cta: "Inspect live checkout",
              href: "/pay/1001",
              icon: Split,
            },
            {
              pillar: "03 · GUARD",
              title: "Orbit Vault",
              status: "LIVE ON TESTNET",
              statusTone: "emerald",
              desc: "Give family, staff, or agents a weekly spending cap with approved merchants, one-tap pause, and an emergency backup lock (post-quantum guardian).",
              cta: "Manage budgets",
              href: "/vault",
              icon: ShieldCheck,
            },
            {
              pillar: "04 · RAILS",
              title: "Orbit Rails & FX Guard",
              status: "TESTNET + MAINNET ADAPTERS",
              statusTone: "amber",
              desc: "Safety-checked USD/NGN rates that pause if price feeds disagree, a live Testnet cash-in/out test ramp (SEP-24), plus mainnet African cash partners still in adapter stage — not live yet.",
              cta: "Check rates & rails",
              href: "/rails",
              icon: Globe,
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
                  <div className="flex items-center justify-between gap-2">
                    <span className="mono-label text-[#9FB3AA]">
                      {card.pillar}
                    </span>
                    <Icon
                      className="w-4 h-4 text-[#10B981]"
                      strokeWidth={1.75}
                    />
                  </div>
                  <h3 className="text-lg font-bold text-[#F3F7F5] group-hover:text-[#34D399] transition">
                    {card.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#9FB3AA] leading-relaxed">
                    {card.desc}
                  </p>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                  <div
                    className={`font-mono text-[10px] tracking-[0.1em] uppercase ${
                      card.statusTone === "amber"
                        ? "text-[#F59E0B]"
                        : "text-[#34D399]"
                    }`}
                  >
                    {card.status}
                  </div>
                  <div className="text-xs font-semibold text-[#F3F7F5] inline-flex items-center gap-1 group-hover:gap-1.5 transition-all">
                    {card.cta} <ArrowRight className="w-3.5 h-3.5 text-[#10B981]" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Pillar 4: Prove — Calm Verifiable Ledger Activity + Collapsible Contract Proof */}
      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">
              Don&apos;t trust the screenshot. Check the ledger.
            </div>
            <h2 className="text-lg font-bold text-[#F3F7F5] mt-1">
              Recent Verified Activity on Stellar Testnet
            </h2>
          </div>
          <Link
            href="/links"
            className="text-xs font-semibold text-[#34D399] hover:underline"
          >
            Route a payment →
          </Link>
        </div>

        {routerData?.events && routerData.events.length > 0 ? (
          <div className="divide-y divide-white/[0.06]">
            {routerData.events.slice(0, 5).map((ev) => (
              <div
                key={ev.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className="w-4 h-4 text-[#10B981] shrink-0"
                    strokeWidth={1.75}
                  />
                  <span className="text-[#F3F7F5]">{describeReceipt(ev)}</span>
                  <span className="font-mono text-[11px] text-[#9FB3AA]">
                    L#{ev.ledger}
                  </span>
                </div>
                <a
                  href={stellarExpertTxUrl(ev.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[11px] text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                >
                  {shortenStellar(ev.txHash, 5)}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[#9FB3AA]">
            No recent Testnet receipts yet — create or pay an Orbit Link to record
            a live receipt on Stellar Testnet.
          </p>
        )}

        {/* Quiet, collapsible ledger proof for auditors & judges (hidden by default so users stay focused) */}
        <details className="pt-3 border-t border-white/[0.06] group">
          <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
            <span className="mono-label">
              Verify On-Chain Contracts &amp; Protocol Details (Stellar Testnet)
            </span>
            <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 grid sm:grid-cols-3 gap-3 text-xs font-mono">
            {[
              { label: "Orbit Links (CAP-84 W... Router)", id: health?.contracts?.router },
              { label: "FX Guard (SEP-40 Oracle Breaker)", id: health?.contracts?.oracleGuard },
              { label: "Orbit Vault (Policy + ML-DSA-65)", id: health?.contracts?.policyVault },
            ].map((c) => (
              <div
                key={c.label}
                className="rounded-xl bg-[#050908] border border-white/[0.08] p-3 space-y-1.5"
              >
                <div className="text-[10px] text-[#9FB3AA] uppercase tracking-wider">
                  {c.label}
                </div>
                {c.id ? (
                  <a
                    href={stellarExpertContractUrl(c.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#38BDF8] hover:underline inline-flex items-center gap-1 break-all"
                  >
                    {shortenStellar(c.id, 6)}
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <span className="text-[#9FB3AA]">Loading...</span>
                )}
              </div>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}
