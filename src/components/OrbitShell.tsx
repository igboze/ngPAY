"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Link2,
  ShieldCheck,
  Globe,
  Wallet,
  LogOut,
  Sparkles,
  Radio,
} from "lucide-react";
import { useStellarWallet } from "./WalletProvider";
import { shortenStellar } from "@/lib/format";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/links", label: "W... Muxed Links", icon: Link2 },
  { href: "/vault", label: "Policy Vault & PQ", icon: ShieldCheck },
  { href: "/rails", label: "FX · CCTP · SEP-24", icon: Globe },
];

export function OrbitShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    publicKey,
    xlmBalance,
    connecting,
    connectKitWallet,
    createDemoWallet,
    disconnect,
  } = useStellarWallet();

  const [ledger, setLedger] = useState<{
    sequence: number;
    protocolVersion: number;
  } | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => {
        if (d?.latestLedger) setLedger(d.latestLedger);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-0">
      {/* Protocol 30 Bell Status Strip */}
      <div className="bg-emerald-950/70 border-b border-emerald-500/20 px-4 py-1.5 text-xs text-emerald-200 flex items-center justify-center gap-3 flex-wrap">
        <span className="inline-flex items-center gap-1.5">
          <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
          <strong>Stellar Protocol {ledger?.protocolVersion ?? 30} &quot;Bell&quot;</strong>{" "}
          (Testnet)
        </span>
        {ledger && (
          <span className="font-mono text-emerald-300/90">
            Ledger #{ledger.sequence.toLocaleString()}
          </span>
        )}
        <span className="text-zinc-400 hidden sm:inline">·</span>
        <span className="text-amber-300 font-medium hidden sm:inline">
          CAP-84 W... Muxed Router · CAP-87 ML-DSA-65 · Reflector SEP-40 · Circle CCTP
        </span>
      </div>

      {/* Main Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#050908]/85 border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center font-extrabold text-sm text-emerald-400">
              ng<span className="text-white">P</span>
            </div>
            <div>
              <div className="font-extrabold text-lg leading-none tracking-tight">
                ng<span className="text-emerald-400">PAY</span>{" "}
                <span className="text-xs font-mono text-amber-400">ORBIT</span>
              </div>
              <div className="text-[10px] text-emerald-300/75 font-medium uppercase tracking-wider">
                Africa → Global · Built on Stellar
              </div>
            </div>
          </Link>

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
                      ? "bg-emerald-500 text-black font-semibold"
                      : "text-zinc-300 hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {publicKey ? (
              <div className="flex items-center gap-1.5">
                <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-mono flex items-center gap-2">
                  <span className="text-emerald-300">
                    {shortenStellar(publicKey, 4)}
                  </span>
                  <span className="text-zinc-400 hidden sm:inline">
                    {xlmBalance.toFixed(1)} XLM
                  </span>
                </div>
                <button
                  onClick={disconnect}
                  title="Disconnect"
                  className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  disabled={connecting}
                  onClick={createDemoWallet}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-amber-300 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  1-Click Testnet Demo
                </button>
                <button
                  disabled={connecting}
                  onClick={connectKitWallet}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs sm:text-sm cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  Connect Wallet
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {children}
      </main>

      <footer className="hidden md:block border-t border-white/[0.06] py-6 mt-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <span>
            <strong>ngPAY Orbit</strong> · Built natively on{" "}
            <strong>Stellar Protocol 30 &quot;Bell&quot;</strong> · Soroban Rust SDK
            30.0.0 · Stellar JS SDK 17.5.0
          </span>
          <div className="flex items-center gap-4">
            <a
              href="https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail"
              target="_blank"
              rel="noreferrer"
              className="hover:text-emerald-400"
            >
              Stellar Hacks: Full Orbit
            </a>
            <a
              href="https://lab.stellar.org"
              target="_blank"
              rel="noreferrer"
              className="hover:text-emerald-400"
            >
              Stellar Lab
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Dock */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-[#060b09]/95 backdrop-blur-xl border-t border-white/[0.08] px-2 py-2 grid grid-cols-4 gap-1">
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
              className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] font-medium ${
                active ? "bg-emerald-500/15 text-emerald-400" : "text-zinc-400"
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
