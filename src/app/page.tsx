"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CreditCard,
  ArrowLeftRight,
  TrendingUp,
  Send,
  Sparkles,
  Globe,
  ShieldCheck,
  Coins,
  ArrowRight,
  Copy,
  Check,
  Bot,
  ExternalLink,
  Zap,
} from "lucide-react";
import { useNgpayAuth } from "@/components/Providers";
import { formatNgn, formatUsd, shortenAddress } from "@/lib/format";

interface MeData {
  user: {
    id: string;
    email: string | null;
    solanaAddress: string | null;
    ngpayHandle: string | null;
    telegramId: string | null;
    telegramUsername: string | null;
    ngpayTier: string;
    hasPajSession: boolean;
  };
  balances: {
    sol: number;
    usdc: number;
    ngpay: number;
    needsStarterGas: boolean;
    tier: string;
  };
  stats: {
    cardsCount: number;
    linksCount: number;
    tradesCount: number;
    pajOrdersCount: number;
  };
  telegramDeepLink: string | null;
}

interface HealthData {
  status: string;
  database: { ok: boolean; error?: string };
  integrations: {
    privyConfigured: boolean;
    vibedConfigured: boolean;
    vibedLiveMode: boolean;
    terminalConfigured: boolean;
    pajConfigured: boolean;
    pajEnv: string;
    nearIntentsJwtConfigured: boolean;
    telegramConfigured: boolean;
    ngpayMintConfigured: boolean;
  };
  metrics: {
    usersCount: number;
    cardsCount: number;
    bridgeCount: number;
    tradesCount: number;
    pajOrdersCount: number;
    linksCount: number;
  };
}

export default function HomePage() {
  const { authenticated, login, apiFetch } = useNgpayAuth();
  const [me, setMe] = useState<MeData | null>(null);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [ngnRate, setNgnRate] = useState<number>(1580);
  const [copiedBotLink, setCopiedBotLink] = useState(false);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => {});

    fetch("/api/pricing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ngn?.onRampRate) setNgnRate(d.ngn.onRampRate);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    apiFetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) setMe(d);
      })
      .catch(() => {});
  }, [authenticated, apiFetch]);

  const botUsername = (
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || "ngPAY_bot"
  ).replace(/^@/, "");
  const funnelBotUrl = `https://t.me/${botUsername}?start=from_bot`;

  const copyFunnelLink = () => {
    navigator.clipboard.writeText(funnelBotUrl);
    setCopiedBotLink(true);
    setTimeout(() => setCopiedBotLink(false), 2000);
  };

  return (
    <div className="space-y-8">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl glass-panel p-6 sm:p-10">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full opacity-25 blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(16,185,129,0.7) 0%, rgba(245,158,11,0.25) 60%, transparent 100%)",
          }}
        />
        <div className="relative grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Africa → Global Dollar OS on Solana · Powered by Vibed + PAJ + NEAR Intents
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.1]">
              Bridge, Trade with{" "}
              <span className="text-emerald-400">Naira (₦)</span> & Spend
              Globally on Instant{" "}
              <span className="text-amber-400">Virtual Cards</span>.
            </h1>

            <p className="text-zinc-300 text-sm sm:text-base max-w-2xl leading-relaxed">
              Move USDT/USDC from <strong>Tron, BSC, Base, Arbitrum, ETH or TON</strong>{" "}
              onto Solana via <strong>NEAR Intents</strong>, deposit or cash out{" "}
              <strong>Naira (₦)</strong> instantly via <strong>PAJ Cash</strong>,
              trade Solana tokens &amp; <strong>Tokenized US Stocks</strong> with Naira,
              and spend anywhere with Apple Pay, Google Pay, or $10.05 online
              virtual cards.
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/cards"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm transition"
              >
                <CreditCard className="w-4 h-4" />
                Issue Virtual Card
              </Link>
              <Link
                href="/trade"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-white font-semibold text-sm transition"
              >
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                Trade w/ Naira (₦)
              </Link>
              <Link
                href="/fund"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 text-zinc-200 font-semibold text-sm transition"
              >
                <ArrowLeftRight className="w-4 h-4 text-amber-400" />
                Bridge &amp; Pay-for-Me Links
              </Link>
            </div>
          </div>

          {/* Account Balance & Virtual Card Snapshot */}
          <div className="lg:col-span-5">
            <div className="virtual-card-surface rounded-2xl p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wider text-emerald-300/80 font-semibold">
                    Solana Wallet · {me?.user?.ngpayTier?.toUpperCase() || "STANDARD"} TIER
                  </div>
                  <div className="text-3xl font-extrabold font-mono mt-1">
                    {formatUsd(me?.balances?.usdc ?? 0)}
                  </div>
                  <div className="text-xs text-zinc-400 font-mono">
                    ≈ {formatNgn((me?.balances?.usdc ?? 0) * ngnRate)} · 1 USD ≈{" "}
                    {formatNgn(ngnRate)}
                  </div>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-mono">
                    <Coins className="w-3.5 h-3.5" />
                    $NGPAY
                  </span>
                  <div className="text-xs text-zinc-400 font-mono mt-1.5">
                    {me?.balances?.sol ?? 0} SOL
                  </div>
                </div>
              </div>

              {me?.balances?.needsStarterGas && authenticated && (
                <div className="text-xs rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-amber-200 flex items-center gap-2">
                  <Zap className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    Low SOL gas ({me.balances.sol} SOL). Keep ~0.005 SOL for
                    Solana Terminal swaps — PAJ first Naira on-ramp supports
                    starter gas drip.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
                <div className="rounded-xl bg-black/30 p-2.5">
                  <div className="text-lg font-bold font-mono text-white">
                    {me?.stats?.cardsCount ?? 0}
                  </div>
                  <div className="text-[11px] text-zinc-400">Virtual Cards</div>
                </div>
                <div className="rounded-xl bg-black/30 p-2.5">
                  <div className="text-lg font-bold font-mono text-emerald-400">
                    {me?.stats?.linksCount ?? 0}
                  </div>
                  <div className="text-[11px] text-zinc-400">ngPAY Links</div>
                </div>
                <div className="rounded-xl bg-black/30 p-2.5">
                  <div className="text-lg font-bold font-mono text-amber-300">
                    {me?.stats?.tradesCount ?? 0}
                  </div>
                  <div className="text-[11px] text-zinc-400">Solana Trades</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                {authenticated ? (
                  <>
                    <span className="font-mono text-zinc-400 truncate">
                      {me?.user?.solanaAddress
                        ? shortenAddress(me.user.solanaAddress, 6)
                        : "Privy Solana Wallet"}
                    </span>
                    {me?.telegramDeepLink && (
                      <a
                        href={me.telegramDeepLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-sky-400 hover:text-sky-300 font-semibold shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {me.user.telegramId ? "Telegram Linked ✓" : "Link Telegram 3DS"}
                      </a>
                    )}
                  </>
                ) : (
                  <button
                    onClick={login}
                    className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm cursor-pointer"
                  >
                    Sign In with Privy (Email or Solana Wallet)
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Hackathon Traction Telemetry */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          {
            label: "Users Onboarded to Solana",
            value: health?.metrics?.usersCount ?? 0,
            sub: "Privy + 500-User Bot Funnel",
            accent: "text-emerald-400",
          },
          {
            label: "Virtual Cards Issued",
            value: health?.metrics?.cardsCount ?? 0,
            sub: "Online ($10.05) & Apple/GPay ($20.10)",
            accent: "text-white",
          },
          {
            label: "NEAR Intents Bridges",
            value: health?.metrics?.bridgeCount ?? 0,
            sub: "Tron · BSC · Base · Arb · ETH → SOL",
            accent: "text-amber-400",
          },
          {
            label: "NGN Ramps & Solana Trades",
            value:
              (health?.metrics?.pajOrdersCount ?? 0) +
              (health?.metrics?.tradesCount ?? 0),
            sub: "PAJ Cash Direct + Vibed Terminal",
            accent: "text-sky-400",
          },
        ].map((stat) => (
          <div key={stat.label} className="glass-panel rounded-2xl p-4 sm:p-5">
            <div className="text-xs text-zinc-400 font-medium">{stat.label}</div>
            <div className={`text-2xl sm:text-3xl font-extrabold font-mono mt-1 ${stat.accent}`}>
              {stat.value}
            </div>
            <div className="text-[11px] text-zinc-500 mt-1">{stat.sub}</div>
          </div>
        ))}
      </section>

      {/* 4 Unified Core Rails */}
      <section className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/cards"
          className="glass-panel rounded-2xl p-5 hover:border-emerald-500/40 transition group flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <CreditCard className="w-5 h-5" />
            </div>
            <h2 className="font-bold text-base">Virtual Cards Hub</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Instant $10.05 Online virtual cards (ChatGPT, Cursor, AWS, Meta
              Ads — no phone, no wait) or $20.10 Apple Pay / Google Pay virtual
              cards with live 3DS OTP &amp; 1-tap Freeze.
            </p>
          </div>
          <span className="text-xs font-semibold text-emerald-400 inline-flex items-center gap-1 group-hover:gap-2 transition-all">
            Open Virtual Cards <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>

        <Link
          href="/fund?tab=bridge"
          className="glass-panel rounded-2xl p-5 hover:border-amber-500/40 transition group flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <Globe className="w-5 h-5" />
            </div>
            <h2 className="font-bold text-base">Any-Chain Bridge (NEAR Intents)</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Deposit USDT/USDC from Tron, BSC, Base, Arbitrum, ETH, TON, or
              Binance/Bybit directly into exact Solana USDC to fund virtual
              cards — zero manual bridging, zero SOL gas.
            </p>
          </div>
          <span className="text-xs font-semibold text-amber-400 inline-flex items-center gap-1 group-hover:gap-2 transition-all">
            Bridge to Solana <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>

        <Link
          href="/fund?tab=naira"
          className="glass-panel rounded-2xl p-5 hover:border-emerald-500/40 transition group flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center font-bold text-lg">
              ₦
            </div>
            <h2 className="font-bold text-base">NGN Ramp &amp; Pay-for-Me Links</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Direct production PAJ Cash Nigerian bank on/off-ramp (NIBSS NIP)
              plus shareable Pay-for-Me, Diaspora, Freelancer Invoice &amp;
              Solana Blink links.
            </p>
          </div>
          <span className="text-xs font-semibold text-emerald-300 inline-flex items-center gap-1 group-hover:gap-2 transition-all">
            Open Naira &amp; Links <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>

        <Link
          href="/trade"
          className="glass-panel rounded-2xl p-5 hover:border-sky-500/40 transition group flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </div>
            <h2 className="font-bold text-base">Trade w/ Naira &amp; US Stocks</h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Vibed Terminal API for Solana tokens, $NGPAY, &amp; Tokenized US
              Stocks. Buy directly with ₦ Naira and sweep profits to your
              virtual card or Nigerian bank in 1 click.
            </p>
          </div>
          <span className="text-xs font-semibold text-sky-400 inline-flex items-center gap-1 group-hover:gap-2 transition-all">
            Launch Terminal <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>
      </section>

      {/* Multi-Chain Bot Onboarding Funnel + Live Integration Readiness */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base">
                  Multi-Chain Trading Bot → Solana Onboarding Bridge
                </h3>
                <p className="text-xs text-zinc-400">
                  Drop this deep-link inside your 500-user multi-chain trading bot
                </p>
              </div>
            </div>
          </div>

          <p className="text-xs text-zinc-300 leading-relaxed">
            Traders on Tron, BSC, Base, Arbitrum, or Ethereum tap one button in
            your existing bot to bridge profits into Solana USDC via{" "}
            <strong>NEAR Intents</strong>, spend globally with an{" "}
            <strong>ngPAY Virtual Card</strong>, or cash out directly to a
            Nigerian bank via <strong>PAJ Cash</strong>.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-black/40 border border-white/10 rounded-xl p-3">
            <code className="text-xs font-mono text-emerald-300 flex-1 truncate">
              {funnelBotUrl}
            </code>
            <button
              onClick={copyFunnelLink}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold cursor-pointer"
            >
              {copiedBotLink ? (
                <>
                  <Check className="w-3.5 h-3.5" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" /> Copy Bot Funnel Link
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap gap-3 text-xs pt-1">
            <a
              href="https://vibed.cards/launchpad"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-medium"
            >
              Launch $NGPAY on Vibed Launchpad <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="https://vibed.cards/developers"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-white font-medium"
            >
              Vibed Partner Panel <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        {/* Live System & Key Readiness */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h3 className="font-bold text-base">Live Stack Status</h3>
          </div>
          <div className="space-y-2 text-xs">
            {[
              {
                name: "PostgreSQL (Prisma)",
                ok: health?.database?.ok,
                label: health?.database?.ok ? "Connected" : "Run docker compose up -d",
              },
              {
                name: "Privy Auth & Solana Wallets",
                ok: health?.integrations?.privyConfigured,
                label: health?.integrations?.privyConfigured
                  ? "Live"
                  : "Local Preview (add PRIVY keys)",
              },
              {
                name: "Vibed Cards API",
                ok: health?.integrations?.vibedConfigured,
                label: health?.integrations?.vibedLiveMode
                  ? "Live Mode"
                  : health?.integrations?.vibedConfigured
                    ? "Sandbox (vbd_test_)"
                    : "Preview (add VIBED_API_KEY)",
              },
              {
                name: "Vibed Terminal API",
                ok: health?.integrations?.terminalConfigured,
                label: health?.integrations?.terminalConfigured
                  ? "Live (pk_term_)"
                  : "Preview (add pk_term_)",
              },
              {
                name: "PAJ Cash NGN Ramp",
                ok: health?.integrations?.pajConfigured,
                label: health?.integrations?.pajConfigured
                  ? `Direct ${health.integrations.pajEnv.toUpperCase()}`
                  : "Add PAJ_API_KEY (Production)",
              },
              {
                name: "NEAR Intents 1Click",
                ok: true,
                label: health?.integrations?.nearIntentsJwtConfigured
                  ? "Partner JWT (0.01%)"
                  : "Live Open API",
              },
              {
                name: "@ngPAY_bot Telegram",
                ok: health?.integrations?.telegramConfigured,
                label: health?.integrations?.telegramConfigured
                  ? "Webhook Ready"
                  : "Add TELEGRAM_BOT_TOKEN",
              },
            ].map((row) => (
              <div
                key={row.name}
                className="flex items-center justify-between py-1.5 border-b border-white/[0.05] last:border-0"
              >
                <span className="text-zinc-300">{row.name}</span>
                <span
                  className={`font-mono px-2 py-0.5 rounded-md ${
                    row.ok
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {row.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
