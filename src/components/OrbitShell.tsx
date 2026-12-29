"use client";

import React from "react";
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
  Download,
  Plus,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { WalletModal } from "./WalletModal";
import { useStellarWallet } from "./WalletProvider";
import { useTelegram } from "./TelegramProvider";
import { usePwa } from "./PwaManager";
import { shortenStellar } from "@/lib/format";

const DESKTOP_NAV = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/links", label: "Orbit Links", icon: Link2 },
  { href: "/vault", label: "Orbit Vault", icon: ShieldCheck },
  { href: "/rails", label: "Orbit Rails", icon: Globe },
  { href: "/telegram", label: "Telegram", icon: Send },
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
    fundWithFriendbot,
    disconnect,
  } = useStellarWallet();
  const { haptic } = useTelegram();
  const { canInstall, openInstallSheet } = usePwa();

  return (
    <div className="min-h-screen flex flex-col bg-[#050908] text-[#F3F7F5] pb-24 md:pb-0">
      <WalletModal />

      {/* Clean User-Centric App Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#050908]/92 border-b border-white/[0.08] pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <BrandMark className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
            <div>
              <div className="font-extrabold text-base sm:text-lg leading-none tracking-tight flex items-baseline gap-1.5">
                <span className="text-[#F3F7F5]">
                  ng<span className="text-[#10B981]">PAY</span>
                </span>
                <span className="font-mono text-[10px] sm:text-[11px] font-semibold tracking-[0.16em] text-[#F59E0B]">
                  ORBIT
                </span>
              </div>
              <div className="text-[9px] sm:text-[10px] font-mono tracking-[0.1em] uppercase text-[#9FB3AA] mt-0.5">
                Built on Stellar
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1 bg-[#0B1210] border border-white/[0.08] rounded-xl p-1">
            {DESKTOP_NAV.map((item) => {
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

          <div className="flex items-center gap-1.5 shrink-0">
            {canInstall && (
              <button
                type="button"
                onClick={openInstallSheet}
                title="Install ngPAY Orbit Mobile App"
                className={`${
                  publicKey ? "hidden sm:inline-flex" : "inline-flex"
                } items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-[#F3F7F5] cursor-pointer shrink-0`}
              >
                <Download className="w-3.5 h-3.5 text-[#34D399]" />
                <span className="hidden sm:inline">Get App</span>
              </button>
            )}

            {publicKey ? (
              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={openWalletModal}
                  title={
                    canSign
                      ? `Connected ${walletMode === "demo" ? "Testnet Wallet" : "Stellar Wallet"} — click to switch`
                      : "Click to switch wallet"
                  }
                  className="px-2 sm:px-2.5 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.05] border border-[#10B981]/30 text-[11px] sm:text-xs font-mono flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        balanceLoaded && !funded ? "#F59E0B" : "#10B981",
                    }}
                  />
                  <span className="text-[#F3F7F5] whitespace-nowrap">
                    {shortenStellar(publicKey, 3)}
                  </span>
                  <span className="text-[#34D399] hidden sm:inline">
                    {xlmBalance.toFixed(0)} XLM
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
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-9">
        {children}
      </main>

      <footer className="hidden md:block border-t border-white/[0.08] py-6 mt-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#9FB3AA]">
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-5 h-5 shrink-0" />
            <span>
              <strong className="text-[#F3F7F5]">ngPAY Orbit</strong> — Money that
              routes itself. Live on Stellar Testnet · Web, Mobile App &amp; Telegram.
            </span>
          </div>
          <div className="flex items-center gap-4 font-mono text-[11px]">
            <Link href="/telegram" className="hover:text-[#34D399]">
              Telegram Bot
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

      {/* Mobile App Bottom Tab Bar with Raised Center Create Action */}
      <nav
        aria-label="Mobile app navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B1210]/96 backdrop-blur-xl border-t border-white/[0.1] px-2 pt-2 pb-[calc(0.55rem+env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 items-end gap-1 max-w-md mx-auto">
          <Link
            href="/"
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] font-medium ${
              pathname === "/" ? "text-[#34D399]" : "text-[#9FB3AA]"
            }`}
          >
            <LayoutDashboard className="w-5 h-5" strokeWidth={1.75} />
            <span>Home</span>
          </Link>

          <Link
            href="/vault"
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] font-medium ${
              pathname.startsWith("/vault")
                ? "text-[#34D399]"
                : "text-[#9FB3AA]"
            }`}
          >
            <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />
            <span>Vault</span>
          </Link>

          <Link
            href="/links"
            onClick={() => haptic("medium")}
            className="flex flex-col items-center justify-center -mt-5"
          >
            <span
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg border-2 border-[#050908] transition ${
                pathname.startsWith("/links") || pathname.startsWith("/pay")
                  ? "bg-[#34D399] text-[#050908]"
                  : "bg-[#10B981] text-[#050908]"
              }`}
            >
              <Plus className="w-6 h-6" strokeWidth={2.4} />
            </span>
            <span className="text-[10px] font-bold text-[#F3F7F5] mt-1">
              Links
            </span>
          </Link>

          <Link
            href="/rails"
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] font-medium ${
              pathname.startsWith("/rails")
                ? "text-[#34D399]"
                : "text-[#9FB3AA]"
            }`}
          >
            <Globe className="w-5 h-5" strokeWidth={1.75} />
            <span>Rails</span>
          </Link>

          <Link
            href="/telegram"
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[10px] font-medium ${
              pathname.startsWith("/telegram")
                ? "text-[#34D399]"
                : "text-[#9FB3AA]"
            }`}
          >
            <Send className="w-5 h-5" strokeWidth={1.75} />
            <span>Bot</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}
