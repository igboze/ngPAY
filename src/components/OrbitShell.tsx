"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Link2,
  ShieldCheck,
  Globe,
  Send,
  Wallet,
  LogOut,
  Droplets,
  Radio,
  AlertCircle,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { WalletModal } from "./WalletModal";
import { useStellarWallet } from "./WalletProvider";
import { useTelegram } from "./TelegramProvider";
import { shortenStellar } from "@/lib/format";

const NAV_ITEMS = [
  { href: "/", label: "Overview", mobileLabel: "Home", icon: LayoutDashboard },
  { href: "/links", label: "Orbit Links", mobileLabel: "Links", icon: Link2 },
  { href: "/vault", label: "Orbit Vault", mobileLabel: "Vault", icon: ShieldCheck },
  { href: "/rails", label: "Orbit Rails", mobileLabel: "Rails", icon: Globe },
  { href: "/telegram", label: "Telegram", mobileLabel: "Telegram", icon: Send },
];

export function OrbitShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    publicKey,
    walletMode,
    canSign,
    funded,
    balanceLoaded,
    xlmBalance,
    connecting,
    openWalletModal,
    createDemoWallet,
    fundWithFriendbot,
    disconnect,
  } = useStellarWallet();
  const { isTelegram, tgUser, haptic } = useTelegram();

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
    <div className="min-h-screen flex flex-col bg-[#050908] text-[#F3F7F5] pb-20 md:pb-0">
      <WalletModal />

      {/* Calm Orbital Status Strip */}
      <div className="bg-[#0B1210] border-b border-white/[0.08] px-4 py-1.5 text-[11px] font-mono text-[#9FB3AA] flex items-center justify-center gap-3 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-[#34D399]">
          <Radio className="w-3 h-3 text-[#10B981]" />
          LIVE ON STELLAR TESTNET
        </span>
        {ledger && (
          <span>
            LEDGER #{ledger.sequence.toLocaleString()} · P{ledger.protocolVersion}
          </span>
        )}
        <span className="hidden sm:inline text-white/20">|</span>
        <span className="hidden sm:inline text-[#F3F7F5]/80">
          {isTelegram
            ? `TELEGRAM MINI APP${tgUser?.username ? ` · @${tgUser.username}` : ""}`
            : "WEB APP + TELEGRAM BOT & MINI APP"}
        </span>
      </div>

      {/* Main Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#050908]/90 border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <BrandMark className="w-9 h-9 shrink-0" />
            <div>
              <div className="font-extrabold text-lg leading-none tracking-tight flex items-baseline gap-1.5">
                <span className="text-[#F3F7F5]">
                  ng<span className="text-[#10B981]">PAY</span>
                </span>
                <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#F59E0B]">
                  ORBIT
                </span>
              </div>
              <div className="text-[10px] font-mono tracking-[0.1em] uppercase text-[#9FB3AA] mt-0.5">
                Built on Stellar
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1 bg-[#0B1210] border border-white/[0.08] rounded-xl p-1">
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
                  onClick={() => haptic("light")}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs lg:text-sm font-medium transition ${
                    active
                      ? "bg-[#10B981] text-[#050908] font-bold"
                      : "text-[#9FB3AA] hover:text-[#F3F7F5] hover:bg-white/[0.04]"
                  }`}
                >
                  <Icon className="w-4 h-4" strokeWidth={1.75} />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5">
            {publicKey ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={openWalletModal}
                  title={
                    canSign
                      ? `Connected ${walletMode === "demo" ? "Testnet Wallet" : "Stellar Wallet"} — click to switch`
                      : "Click to switch wallet"
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-[#0B1210] hover:bg-white/[0.05] border border-[#10B981]/30 text-xs font-mono flex items-center gap-2 cursor-pointer"
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor:
                        balanceLoaded && !funded ? "#F59E0B" : "#10B981",
                    }}
                  />
                  <span className="text-[#F3F7F5]">
                    {shortenStellar(publicKey, 4)}
                  </span>
                  <span className="text-[#34D399] hidden sm:inline">
                    {xlmBalance.toFixed(1)} XLM
                  </span>
                </button>
                <button
                  disabled={connecting}
                  onClick={() => {
                    haptic("light");
                    fundWithFriendbot();
                  }}
                  title="Add free Testnet XLM"
                  className="p-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#34D399] cursor-pointer"
                >
                  <Droplets className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  onClick={() => {
                    haptic("light");
                    disconnect();
                  }}
                  title="Disconnect"
                  className="p-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
                >
                  <LogOut className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  disabled={connecting}
                  onClick={() => {
                    haptic("medium");
                    createDemoWallet();
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] text-xs font-semibold text-[#F3F7F5] cursor-pointer"
                >
                  <span>{isTelegram ? "Start Testnet Wallet" : "Try Free Wallet"}</span>
                </button>
                <button
                  disabled={connecting}
                  onClick={() => {
                    haptic("light");
                    openWalletModal();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs sm:text-sm cursor-pointer transition"
                >
                  <Wallet className="w-4 h-4" strokeWidth={2} />
                  <span>Connect Wallet</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Auto-Detected Unfunded Testnet Account Helper Banner */}
      {publicKey && balanceLoaded && !funded && (
        <div className="bg-[#F59E0B]/12 border-b border-[#F59E0B]/30 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#F3F7F5]">
              <AlertCircle className="w-4 h-4 text-[#F59E0B] shrink-0" />
              <span>
                Your connected Testnet wallet (
                <span className="font-mono text-[#F59E0B]">
                  {shortenStellar(publicKey, 5)}
                </span>
                ) has 0 XLM and needs activation before signing transactions.
              </span>
            </div>
            <button
              type="button"
              disabled={connecting}
              onClick={fundWithFriendbot}
              className="px-3.5 py-1.5 rounded-lg bg-[#F59E0B] hover:bg-[#F59E0B]/90 text-[#050908] font-bold text-xs cursor-pointer shrink-0"
            >
              {connecting
                ? "Activating..."
                : "Activate Free (+10,000 Testnet XLM)"}
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {children}
      </main>

      <footer className="hidden md:block border-t border-white/[0.08] py-6 mt-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#9FB3AA]">
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-5 h-5 shrink-0" />
            <span>
              <strong className="text-[#F3F7F5]">ngPAY Orbit</strong> — Money that
              routes itself. Africa-to-global programmable money, built on Stellar.
            </span>
          </div>
          <div className="flex items-center gap-4 font-mono text-[11px]">
            <Link href="/telegram" className="hover:text-[#34D399]">
              Web + Telegram
            </Link>
            <a
              href="https://stellar.expert/explorer/testnet"
              target="_blank"
              rel="noreferrer"
              className="text-[#38BDF8] hover:underline"
            >
              Stellar Testnet Explorer
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile / Telegram Mini App Bottom Dock */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-[#050908]/95 backdrop-blur-xl border-t border-white/[0.08] px-1.5 py-2 grid grid-cols-5 gap-1">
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
              onClick={() => haptic("light")}
              className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] font-medium ${
                active
                  ? "bg-[#10B981]/15 text-[#34D399]"
                  : "text-[#9FB3AA]"
              }`}
            >
              <Icon className="w-4 h-4" strokeWidth={1.75} />
              <span>{item.mobileLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
