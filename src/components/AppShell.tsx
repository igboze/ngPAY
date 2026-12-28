"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CreditCard,
  ArrowLeftRight,
  TrendingUp,
  LayoutDashboard,
  Send,
  Wallet,
  LogOut,
  Sparkles,
  CheckCircle2,
  FlaskConical,
} from "lucide-react";
import { useNgpayAuth } from "./Providers";
import { shortenAddress } from "@/lib/format";

interface HealthSummary {
  integrations?: {
    privyConfigured: boolean;
    vibedConfigured: boolean;
    vibedLiveMode: boolean;
    vibedSandboxMode: boolean;
    terminalConfigured: boolean;
    pajConfigured: boolean;
    pajEnv: string;
    telegramConfigured: boolean;
    ngpayMintConfigured: boolean;
  };
}

const NAV_ITEMS = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/cards", label: "Virtual Cards", icon: CreditCard },
  { href: "/fund", label: "Fund & Links", icon: ArrowLeftRight },
  { href: "/trade", label: "Trade w/ ₦", icon: TrendingUp },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { authenticated, privyEnabled, email, solanaAddress, login, logout } =
    useNgpayAuth();
  const [health, setHealth] = useState<HealthSummary | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});
  }, []);

  const botUsername = (
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || "ngPAY_bot"
  ).replace(/^@/, "");

  const isSandbox = health?.integrations
    ? !health.integrations.vibedLiveMode
    : true;

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-0">
      {/* Top Status Ribbon */}
      {isSandbox && (
        <div className="bg-emerald-950/70 border-b border-emerald-500/20 px-4 py-1.5 text-xs text-emerald-200 flex items-center justify-center gap-2 flex-wrap">
          <FlaskConical className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>
            <strong>
              {health?.integrations?.vibedConfigured
                ? "Vibed Sandbox Mode"
                : "Local Preview Mode"}
            </strong>{" "}
            · PAJ Cash:{" "}
            <strong className="text-amber-300">
              {health?.integrations?.pajEnv?.toUpperCase() || "PRODUCTION"}
            </strong>{" "}
            · NEAR Intents 1Click:{" "}
            <strong className="text-emerald-300">LIVE</strong>
          </span>
        </div>
      )}

      {/* Main Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#050807]/85 border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center font-extrabold text-sm tracking-tight text-emerald-400 group-hover:bg-emerald-500/25 transition">
              ng<span className="text-white">P</span>
            </div>
            <div>
              <div className="font-extrabold text-lg leading-none tracking-tight">
                ng<span className="text-emerald-400">PAY</span>
              </div>
              <div className="text-[10px] text-emerald-300/75 font-medium tracking-wide uppercase">
                Africa → Global · Solana
              </div>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1 bg-white/[0.03] border border-white/[0.06] rounded-xl p-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                    active
                      ? "bg-emerald-500 text-black font-semibold shadow-sm"
                      : "text-zinc-300 hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 transition"
            >
              <Send className="w-3.5 h-3.5 text-sky-400" />@{botUsername}
            </a>

            {authenticated ? (
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="font-mono text-emerald-100">
                    {solanaAddress
                      ? shortenAddress(solanaAddress)
                      : email || "Connected"}
                  </span>
                  {!privyEnabled && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                      Preview
                    </span>
                  )}
                </div>
                <button
                  onClick={() => logout()}
                  title="Sign out"
                  className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-white transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={login}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm transition cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="hidden md:block border-t border-white/[0.06] py-6 mt-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              <strong>ngPAY</strong> · Powered by Vibed White-Labels (Cards API,
              Terminal API & Telegram Bot), NEAR Intents 1Click, PAJ Cash &
              Privy on Solana.
            </span>
          </div>
          <div className="flex items-center gap-4">
            <a
              href="https://vibed.cards/launchpad"
              target="_blank"
              rel="noreferrer"
              className="hover:text-emerald-400 transition"
            >
              $NGPAY Launchpad
            </a>
            <a
              href="https://vibed.cards/hackathon"
              target="_blank"
              rel="noreferrer"
              className="hover:text-emerald-400 transition"
            >
              Vibed Hackathon
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Dock */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-[#070b0a]/95 backdrop-blur-xl border-t border-white/[0.08] px-2 py-2 grid grid-cols-4 gap-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[11px] font-medium transition ${
                active
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
