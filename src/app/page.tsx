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
  Smartphone,
  Wallet,
  QrCode,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";
import { useStellarWallet } from "@/components/WalletProvider";
import { usePwa } from "@/components/PwaManager";
import { formatNgn, formatUsd, fromStroops, shortenStellar } from "@/lib/format";
import { stellarExpertContractUrl, stellarExpertTxUrl } from "@/lib/stellar-config";

interface HealthResponse {
  contracts: {
    router: string;
    oracleGuard: string;
    policyVault: string;
  };
}

interface OracleResponse {
  fx: {
    ngnPerUsd: number;
  };
  crypto: {
    xlmUsd: number | null;
  };
  guardedOnChain?: {
    xlmGuard?: { spread_bps?: number } | null;
  };
}

interface RouterEvent {
  id: string;
  ledger: number;
  txHash: string;
  value?: Record<string, unknown> | null;
}

interface RouterResponse {
  stats: {
    total_deposits: string;
  };
  events: RouterEvent[];
}

function describeReceipt(ev: RouterEvent): string {
  const v = ev.value && typeof ev.value === "object" ? ev.value : null;
  if (!v) return "Verified payment event";
  if ("total_amount" in v) {
    const total = fromStroops(String(v.total_amount)).toFixed(1);
    const w = fromStroops(String(v.to_wallet || "0")).toFixed(1);
    const y = fromStroops(String(v.to_yield || "0")).toFixed(1);
    const s = fromStroops(String(v.to_spend || "0")).toFixed(1);
    return `Paid ${total} XLM — routed ${w} Wallet · ${y} Yield · ${s} Spend`;
  }
  if ("target_amount" in v) {
    return `Created Orbit Link — split ${Number(v.split_wallet_bps || 0) / 100}% / ${Number(v.split_yield_bps || 0) / 100}% / ${Number(v.split_spend_bps || 0) / 100}%`;
  }
  return "Verified ledger activity";
}

export default function HomePage() {
  const { publicKey, xlmBalance, openWalletModal } = useStellarWallet();
  const { canInstall, openInstallSheet } = usePwa();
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
  const xlmUsd = oracles?.crypto?.xlmUsd ?? 0.11;
  const xlmSpread = oracles?.guardedOnChain?.xlmGuard?.spread_bps;
  const ngnTotal = previewUsd * ngnRate;
  const walletUsdValue = xlmBalance * xlmUsd;
  const walletNgnValue = walletUsdValue * ngnRate;

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Mobile-App First Balance & Quick Actions Dashboard (Mobile View) */}
      <section className="md:hidden orbit-card rounded-3xl p-5 space-y-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">
              {publicKey ? "Your Testnet Balance" : "ngPAY Orbit Mobile"}
            </div>
            {publicKey ? (
              <>
                <div className="text-3xl font-extrabold font-mono text-[#F3F7F5] mt-1">
                  {formatNgn(walletNgnValue)}
                </div>
                <div className="text-xs font-mono text-[#9FB3AA] mt-0.5">
                  {formatUsd(walletUsdValue)} · {xlmBalance.toFixed(1)} XLM
                </div>
              </>
            ) : (
              <>
                <div className="text-2xl font-extrabold text-[#F3F7F5] mt-1">
                  Money that routes itself.
                </div>
                <div className="text-xs text-[#9FB3AA] mt-0.5">
                  Connect or create a free wallet to start in 5 seconds.
                </div>
              </>
            )}
          </div>
          {canInstall && (
            <button
              type="button"
              onClick={openInstallSheet}
              className="px-2.5 py-1.5 rounded-xl bg-[#050908]/80 border border-white/[0.12] text-[11px] font-semibold text-[#34D399] inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Install
            </button>
          )}
        </div>

        {!publicKey && (
          <button
            type="button"
            onClick={openWalletModal}
            className="w-full py-3 rounded-xl bg-[#10B981] text-[#050908] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Wallet className="w-4 h-4" />
            Connect or Start Free Wallet
          </button>
        )}

        {/* Thumb-Friendly Quick Actions */}
        <div className="grid grid-cols-4 gap-2 pt-1">
          {[
            { label: "New Link", href: "/links", icon: Link2, accent: true },
            { label: "Pay #1001", href: "/pay/1001", icon: QrCode, accent: false },
            { label: "Budget", href: "/vault", icon: ShieldCheck, accent: false },
            { label: "FX Rates", href: "/rails", icon: Globe, accent: false },
          ].map((a) => {
            const Icon = a.icon;
            return (
              <Link
                key={a.label}
                href={a.href}
                className="flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-2xl bg-[#050908]/75 border border-white/[0.08] active:scale-95 transition"
              >
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    a.accent
                      ? "bg-[#10B981] text-[#050908]"
                      : "bg-[#0B1210] text-[#34D399]"
                  }`}
                >
                  <Icon className="w-4 h-4" strokeWidth={2} />
                </span>
                <span className="text-[11px] font-semibold text-[#F3F7F5]">
                  {a.label}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Main Hero + Interactive Split Preview */}
      <section className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-10">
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
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.06] text-[#F3F7F5]">
              Money that routes itself.{" "}
              <span className="text-[#10B981]">One link.</span>{" "}
              <span className="text-[#F59E0B]">Every destination.</span>
            </h1>

            <p className="text-[#9FB3AA] text-sm sm:text-lg max-w-2xl leading-relaxed">
              Share one payment link with any client or family member abroad.
              Every payment splits automatically across your{" "}
              <strong className="text-[#F3F7F5]">wallet, yield, and spend</strong>{" "}
              — with guarded Naira FX rates, budgeted family allowances, and
              identical access on{" "}
              <strong className="text-[#F3F7F5]">
                Web, Mobile App, and Telegram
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
                Use in Telegram
              </Link>
            </div>
          </div>

          {/* Interactive Incoming Payment Simulator */}
          <div className="lg:col-span-5">
            <div className="orbit-card rounded-2xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="mono-label text-[#34D399]">
                    Live FX Guard · USD / NGN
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
                  {xlmSpread !== undefined ? `SPREAD ${xlmSpread} BPS` : "FX GUARD ON"}
                </span>
              </div>

              <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[#9FB3AA]">
                    When a client pays you
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[100, 500, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setPreviewUsd(amt)}
                        className={`px-2.5 py-1 rounded-lg font-mono text-[11px] cursor-pointer transition ${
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
                  Try Live Checkout #1001 <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <span className="font-mono text-[11px] text-[#9FB3AA]">
                  {routerData?.stats?.total_deposits ?? "0"} SPLITS SETTLED
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Four Plain-English User Outcomes */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">What You Can Do Today</div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F3F7F5] mt-1">
              Built for how cross-border money actually moves
            </h2>
          </div>
          {canInstall && (
            <button
              type="button"
              onClick={openInstallSheet}
              className="text-xs font-semibold text-[#34D399] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              Install Mobile App
            </button>
          )}
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              pillar: "01 · ROUTE",
              title: "Orbit Links",
              status: "LIVE ON TESTNET",
              statusTone: "emerald",
              desc: "Share one payment link or QR code. Clients pay once — funds route straight to your rules automatically.",
              cta: "Create a link",
              href: "/links",
              icon: Link2,
            },
            {
              pillar: "02 · SPLIT",
              title: "Automatic 3-Way Split",
              status: "LIVE ON TESTNET",
              statusTone: "emerald",
              desc: "Every invoice or diaspora transfer divides instantly into Wallet, Yield, and Spend destinations in one settlement.",
              cta: "Try live checkout",
              href: "/pay/1001",
              icon: Split,
            },
            {
              pillar: "03 · GUARD",
              title: "Orbit Vault",
              status: "LIVE ON TESTNET",
              statusTone: "emerald",
              desc: "Give family, staff, or agents a weekly spending cap with approved merchants, 1-tap freeze, and a quantum-safe backup lock.",
              cta: "Manage budgets",
              href: "/vault",
              icon: ShieldCheck,
            },
            {
              pillar: "04 · RAILS",
              title: "Orbit Rails & FX Guard",
              status: "TESTNET + MAINNET ADAPTERS",
              statusTone: "amber",
              desc: "Guarded USD/NGN rates that halt if feeds disagree, live Testnet SEP-24 ramp, plus mainnet African anchor adapters.",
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

                <div className="space-y-2 pt-2 border-t border-white/[0.06]">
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
                    {card.cta}{" "}
                    <ArrowRight className="w-3.5 h-3.5 text-[#10B981]" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Recent Verified Activity + Quiet Ledger Verification Drawer */}
      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="mono-label text-[#34D399]">
              Don&apos;t trust the screenshot. Check the ledger.
            </div>
            <h2 className="text-lg font-bold text-[#F3F7F5] mt-1">
              Recent Verified Activity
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
            Create or pay an Orbit Link to see live verified receipts here.
          </p>
        )}

        <details className="pt-3 border-t border-white/[0.06] group">
          <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
            <span className="mono-label">
              Verify On-Chain Contracts (Stellar Testnet)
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
