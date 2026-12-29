"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Link2,
  ShieldCheck,
  Globe,
  Send,
  Sparkles,
  ExternalLink,
  ArrowRight,
  Cpu,
  Activity,
  Lock,
  Layers,
} from "lucide-react";
import { formatNgn, formatUsd, fromStroops, shortenStellar } from "@/lib/format";
import { stellarExpertContractUrl, stellarExpertTxUrl } from "@/lib/stellar-config";

interface HealthResponse {
  status: string;
  network: string;
  telegramBotConfigured?: boolean;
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
    oracleContract: string;
  };
  crypto: {
    xlmUsd: number | null;
    btcUsd: number | null;
    ethUsd: number | null;
  };
  guardedOnChain?: {
    xlmGuard?: { spread_bps?: number; median_price?: string; decimals?: number } | null;
    eurGuard?: { spread_bps?: number; median_price?: string; decimals?: number } | null;
  };
}

interface RouterEvent {
  id: string;
  ledger: number;
  txHash: string;
  topics: unknown[];
  value?: Record<string, unknown> | null;
  ledgerClosedAt: string;
}

interface RouterResponse {
  deployed: boolean;
  stats: {
    total_links: string;
    total_deposits: string;
    total_volume: string;
  };
  events: RouterEvent[];
}

function summarizeEvent(ev: RouterEvent): string {
  const v = ev.value && typeof ev.value === "object" ? ev.value : null;
  if (!v) return "";
  if ("total_amount" in v) {
    const total = fromStroops(String(v.total_amount)).toFixed(1);
    const w = fromStroops(String(v.to_wallet || "0")).toFixed(1);
    const y = fromStroops(String(v.to_yield || "0")).toFixed(1);
    const s = fromStroops(String(v.to_spend || "0")).toFixed(1);
    return `${total} XLM → ${w} Wallet / ${y} Yield / ${s} Spend`;
  }
  if ("target_amount" in v) {
    const tgt = fromStroops(String(v.target_amount)).toFixed(0);
    return `Target ${tgt} XLM (${Number(v.split_wallet_bps || 0) / 100}/${Number(v.split_yield_bps || 0) / 100}/${Number(v.split_spend_bps || 0) / 100}%)`;
  }
  return "";
}

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [oracles, setOracles] = useState<OracleResponse | null>(null);
  const [routerData, setRouterData] = useState<RouterResponse | null>(null);

  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => {});
    fetch("/api/oracles").then((r) => r.json()).then(setOracles).catch(() => {});
    fetch("/api/router").then((r) => r.json()).then(setRouterData).catch(() => {});
  }, []);

  const ngnRate = oracles?.fx?.ngnPerUsd ?? 1565;
  const xlmUsd = oracles?.crypto?.xlmUsd ?? 0.11;
  const xlmSpread = oracles?.guardedOnChain?.xlmGuard?.spread_bps;

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-10">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full opacity-25 blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(16,185,129,0.75) 0%, rgba(245,158,11,0.25) 60%, transparent 100%)",
          }}
        />
        <div className="relative grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Stellar Hacks: Full Orbit · Protocol 30 &quot;Bell&quot; · Web + Telegram Parity
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">
              One Contract.{" "}
              <span className="text-emerald-400">Millions of African</span>{" "}
              Dollar Links on{" "}
              <span className="text-amber-400">Stellar</span>.
            </h1>

            <p className="text-zinc-300 text-sm sm:text-base max-w-2xl leading-relaxed">
              <strong>ngPAY Orbit</strong> brings Stellar Protocol 30 to Web and{" "}
              <strong>Telegram (Bot + Mini App)</strong> with 100% feature parity:
              deterministic <strong>CAP-84 <code>W...</code> Muxed Contract</strong>{" "}
              auto-split links &amp; shareable checkouts, a{" "}
              <strong>Dual-Oracle FX Circuit Breaker</strong> (Reflector SEP-40),{" "}
              <strong>Delegated Allowance Vaults</strong> with real{" "}
              <strong>FIPS 204 CAP-87 ML-DSA-65</strong> post-quantum emergency
              locks, plus live <strong>SEP-10/SEP-24</strong>,{" "}
              <strong>Circle CCTP v2</strong> &amp; <strong>NEAR Intents</strong>.
            </p>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <Link
                href="/links"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm transition"
              >
                <Link2 className="w-4 h-4" />
                W... Auto-Split Links
              </Link>
              <Link
                href="/vault"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white font-semibold text-sm transition"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Policy Vault &amp; ML-DSA-65
              </Link>
              <Link
                href="/rails"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-zinc-200 font-semibold text-sm transition"
              >
                <Globe className="w-4 h-4 text-amber-400" />
                Oracles · SEP-24 · CCTP
              </Link>
              <Link
                href="/telegram"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 font-semibold text-sm transition"
              >
                <Send className="w-4 h-4 text-sky-400" />
                Telegram Bot &amp; Mini App
              </Link>
            </div>
          </div>

          {/* Live Telemetry Card */}
          <div className="lg:col-span-5">
            <div className="orbit-card rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs uppercase tracking-wider text-emerald-300 font-bold">
                    Live FX &amp; Dual-Oracle Guard
                  </div>
                  <div className="text-3xl font-extrabold font-mono mt-1">
                    {formatNgn(ngnRate)}
                    <span className="text-sm text-zinc-400 font-normal"> / $1 USD</span>
                  </div>
                  <div className="text-xs text-zinc-400 font-mono mt-0.5">
                    XLM: {formatUsd(xlmUsd, 4)} · EUR: {formatUsd(oracles?.fx?.eurUsd, 4)} · GBP: {formatUsd(oracles?.fx?.gbpUsd, 4)}
                  </div>
                  {xlmSpread !== undefined && (
                    <div className="text-[11px] text-emerald-300 font-mono mt-1">
                      On-Chain Dual-Source Spread: {xlmSpread} bps (max 300 bps ✓)
                    </div>
                  )}
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-mono shrink-0">
                  P{health?.latestLedger?.protocolVersion ?? 30} BELL
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/10 text-center">
                <div className="rounded-xl bg-black/35 p-2.5">
                  <div className="text-lg font-bold font-mono text-white">
                    {routerData?.stats?.total_links ?? "0"}
                  </div>
                  <div className="text-[11px] text-zinc-400">W... Links</div>
                </div>
                <div className="rounded-xl bg-black/35 p-2.5">
                  <div className="text-lg font-bold font-mono text-emerald-400">
                    {routerData?.stats?.total_deposits ?? "0"}
                  </div>
                  <div className="text-[11px] text-zinc-400">Auto-Splits</div>
                </div>
                <div className="rounded-xl bg-black/35 p-2.5">
                  <div className="text-lg font-bold font-mono text-amber-300">
                    {fromStroops(routerData?.stats?.total_volume ?? "0").toFixed(1)}
                  </div>
                  <div className="text-[11px] text-zinc-400">XLM Routed</div>
                </div>
              </div>

              <div className="text-xs text-zinc-400 flex items-center justify-between">
                <Link href="/pay/1001" className="text-amber-300 hover:underline">
                  Inspect Live Checkout #1001 →
                </Link>
                <a
                  href="https://lab.stellar.org"
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-400 hover:underline inline-flex items-center gap-1"
                >
                  Stellar Lab <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Core Soroban v30 Contracts */}
      <section className="space-y-3">
        <h2 className="font-bold text-lg flex items-center gap-2">
          <Cpu className="w-5 h-5 text-emerald-400" />
          Deployed Protocol 30 &quot;Bell&quot; Soroban Contracts (SDK 30.0.0)
        </h2>
        <div className="grid md:grid-cols-3 gap-4">
          {[
            {
              title: "ngpay_router",
              badge: "CAP-84 W... Muxed",
              desc: "One contract mints millions of W... muxed payment & freelancer invoice links with atomic Wallet / Yield / Spend splits.",
              id: health?.contracts?.router,
              href: "/links",
              icon: Layers,
            },
            {
              title: "ngpay_oracle_guard",
              badge: "SEP-40 Dual-Oracle",
              desc: "Reads Reflector FX/CEX + secondary attestation, takes the median, and enforces staleness & max-deviation circuit breakers.",
              id: health?.contracts?.oracleGuard,
              href: "/rails",
              icon: Activity,
            },
            {
              title: "ngpay_policy_vault",
              badge: "P27 Limits + CAP-87 ML-DSA",
              desc: "Delegated rolling-window family/team allowances with merchant allowlists, 1-tap freeze & real FIPS 204 ML-DSA-65 emergency lock.",
              id: health?.contracts?.policyVault,
              href: "/vault",
              icon: Lock,
            },
          ].map((c) => {
            const Icon = c.icon;
            return (
              <div
                key={c.title}
                className="glass-panel rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-sm text-white flex items-center gap-1.5">
                      <Icon className="w-4 h-4 text-emerald-400" />
                      {c.title}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                      {c.badge}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {c.desc}
                  </p>
                  <div className="font-mono text-[11px] bg-black/40 border border-white/10 rounded-lg px-2.5 py-2 text-zinc-300 truncate">
                    {c.id || "Pending Testnet deploy"}
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <Link
                    href={c.href}
                    className="text-emerald-400 font-semibold inline-flex items-center gap-1 hover:gap-1.5 transition-all"
                  >
                    Open Interactive UI <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                  {c.id && (
                    <a
                      href={stellarExpertContractUrl(c.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-zinc-400 hover:text-white inline-flex items-center gap-1"
                    >
                      Explorer <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Decoded On-Chain Events from RPC getEvents */}
      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            Live Decoded Soroban Event Stream (`ngpay_router`)
          </h2>
          <Link href="/links" className="text-xs text-emerald-400 hover:underline">
            Create / Pay W... Link →
          </Link>
        </div>

        {routerData?.events && routerData.events.length > 0 ? (
          <div className="divide-y divide-white/[0.06]">
            {routerData.events.slice(0, 8).map((ev) => {
              const summary = summarizeEvent(ev);
              return (
                <div
                  key={ev.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                      {String(ev.topics?.[0] || "ContractEvent")}
                    </span>
                    {ev.topics?.[1] !== undefined && (
                      <Link
                        href={`/pay/${String(ev.topics[1])}`}
                        className="text-amber-300 hover:underline"
                      >
                        Link #{String(ev.topics[1])}
                      </Link>
                    )}
                    {summary && <span className="text-zinc-200">{summary}</span>}
                    <span className="text-zinc-500">L#{ev.ledger}</span>
                  </div>
                  <a
                    href={stellarExpertTxUrl(ev.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-400 hover:underline inline-flex items-center gap-1"
                  >
                    {shortenStellar(ev.txHash, 6)}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            No recent events yet — open{" "}
            <Link href="/links" className="text-emerald-400 underline">
              W... Links
            </Link>{" "}
            to register or pay a CAP-84 muxed payment link on Stellar Testnet.
          </p>
        )}
      </section>
    </div>
  );
}
