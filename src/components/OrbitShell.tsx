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
  AlertTriangle,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { WalletModal } from "./WalletModal";
import { useStellarWallet } from "./WalletProvider";
import { useTelegram } from "./TelegramProvider";
import { usePwa } from "./PwaManager";
import { useCurrency } from "./CurrencyProvider";
import { shortenStellar } from "@/lib/format";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

const DESKTOP_NAV = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/links", label: "Payment Links", icon: Link2 },
  { href: "/vault", label: "Budgets", icon: ShieldCheck },
  { href: "/rails", label: "Rates & Cash-Out", icon: Globe },
  { href: "/telegram", label: "Telegram", icon: Send },
];

const TRUST_LINKS = [
  { href: "/about", label: "About & Custody" },
  { href: "/fees", label: "Fees" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/support", label: "Support" },
];

function isNavActive(pathname: string, href: string): boolean {
  const clean = (pathname || "/").replace(/\/+$/, "") || "/";
  if (href === "/") return clean === "/";
  if (href === "/links") {
    return clean === "/links" || clean.startsWith("/links/") || clean.startsWith("/pay");
  }
  return clean === href || clean.startsWith(`${href}/`);
}

export function OrbitShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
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
  const { currency, setCurrency, formatPrimaryFiat } = useCurrency();

  return (
    <div className="min-h-screen flex flex-col bg-[#050908] text-[#F3F7F5] pb-24 md:pb-0 overflow-x-clip">
      <WalletModal />

      {/* P0 #1: Network-config-driven Testnet clarity banner — removing Testnet config removes it in one place */}
      {STELLAR_CONFIG.isTestnet && (
        <div
          role="status"
          className="bg-[#0B1210] border-b border-[#F59E0B]/35 px-3 sm:px-6 py-2 text-xs text-[#F3F7F5]"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
              <span className="font-semibold text-[#F59E0B]">
                Testnet demo — no real funds move.
              </span>
              <span className="hidden sm:inline text-[#9FB3AA]">
                Every transaction uses free Stellar Testnet tokens.
              </span>
            </div>
            <Link
              href="/about"
              className="font-mono text-[11px] text-[#34D399] hover:underline shrink-0"
            >
              How custody works →
            </Link>
          </div>
        </div>
      )}

      {/* Clean User-Centric App Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#050908]/94 border-b border-white/[0.08] pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <Link href="/" className="flex items-center gap-2 sm:gap-2.5 shrink-0">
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
              <div className="text-[10px] font-mono tracking-[0.08em] uppercase text-[#9FB3AA] mt-0.5">
                Built on Stellar
              </div>
            </div>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-1 bg-[#0B1210] border border-white/[0.08] rounded-xl p-1"
          >
            {DESKTOP_NAV.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => haptic("light")}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs xl:text-sm font-medium transition whitespace-nowrap ${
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
            {/* Switchable Fiat Currency Toggle (remembered across all screens) */}
            <div
              role="group"
              aria-label="Display currency"
              className="inline-flex items-center rounded-xl bg-[#0B1210] border border-white/[0.1] p-0.5 font-mono text-[11px]"
            >
              {(["USD", "NGN"] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => {
                    haptic("light");
                    setCurrency(cur);
                  }}
                  className={`px-2 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                    currency === cur
                      ? "bg-[#10B981] text-[#050908]"
                      : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                  }`}
                >
                  {cur === "NGN" ? "₦" : "$"}
                  <span className="hidden sm:inline ml-0.5">{cur}</span>
                </button>
              ))}
            </div>

            {canInstall && (
              <button
                type="button"
                onClick={openInstallSheet}
                title="Install ngPAY Orbit Mobile App"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-[#F3F7F5] cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-[#34D399]" />
                <span className="hidden xl:inline">Get App</span>
              </button>
            )}

            {publicKey ? (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={openWalletModal}
                  title={
                    canSign
                      ? `Connected ${walletMode === "demo" ? "Testnet Demo Wallet" : "Stellar Wallet"} (${xlmBalance.toFixed(1)} XLM) — click to switch`
                      : "Click to switch wallet"
                  }
                  className="px-2 sm:px-2.5 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.05] border border-[#10B981]/30 text-[11px] sm:text-xs font-mono flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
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
                  <span className="text-[#34D399] hidden sm:inline whitespace-nowrap">
                    {formatPrimaryFiat(xlmBalance)}
                  </span>
                </button>
                {STELLAR_CONFIG.isTestnet && (
                  <button
                    disabled={connecting}
                    onClick={() => {
                      haptic("light");
                      fundWithFriendbot();
                    }}
                    title="Add free Testnet XLM"
                    className="p-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#34D399] cursor-pointer shrink-0"
                  >
                    <Droplets className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                )}
                <button
                  onClick={() => {
                    haptic("light");
                    disconnect();
                  }}
                  title="Disconnect wallet"
                  className="p-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer shrink-0"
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
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs sm:text-sm cursor-pointer transition whitespace-nowrap shrink-0"
              >
                <Wallet className="w-4 h-4" strokeWidth={2} />
                <span className="hidden xs:inline sm:inline">Connect</span>
                <span className="hidden sm:inline"> Wallet</span>
              </button>
            )}
          </div>
        </div>

        {/* Tablet nav bar (md..lg) so medium screens also keep full navigation */}
        <nav
          aria-label="Tablet navigation"
          className="hidden md:flex lg:hidden items-center justify-center gap-1 px-4 pb-2.5"
        >
          {DESKTOP_NAV.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => haptic("light")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  active
                    ? "bg-[#10B981] text-[#050908] font-bold"
                    : "text-[#9FB3AA] hover:text-[#F3F7F5] hover:bg-white/[0.04]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-9">
        {children}
      </main>

      {/* Trust & Compliance Footer (visible on both desktop and mobile above bottom nav) */}
      <footer className="border-t border-white/[0.08] py-6 mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#9FB3AA]">
            <div className="flex items-center gap-2.5">
              <BrandMark className="w-5 h-5 shrink-0" />
              <span>
                <strong className="text-[#F3F7F5]">ngPAY Orbit</strong> — Money
                that routes itself.{" "}
                {STELLAR_CONFIG.isTestnet
                  ? "Live on Stellar Testnet (no real funds move)."
                  : "Built on Stellar."}{" "}
                Web, Mobile App &amp; Telegram.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              {TRUST_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="text-[#9FB3AA] hover:text-[#34D399] transition"
                >
                  {item.label}
                </Link>
              ))}
              <Link
                href="/telegram"
                className="text-[#9FB3AA] hover:text-[#34D399] transition"
              >
                Telegram Bot
              </Link>
              <a
                href="https://stellar.expert/explorer/testnet"
                target="_blank"
                rel="noreferrer"
                className="font-mono text-[11px] text-[#38BDF8] hover:underline"
              >
                Testnet Explorer
              </a>
            </div>
          </div>
          <p className="text-[11px] text-[#9FB3AA] leading-relaxed">
            Official Telegram handle:{" "}
            <span className="font-mono text-[#F3F7F5]">
              @{STELLAR_CONFIG.officialTelegramHandle}
            </span>
            . ngPAY Orbit will never ask for your recovery phrase or secret key.
          </p>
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
            aria-current={isNavActive(pathname, "/") ? "page" : undefined}
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[11px] font-medium ${
              isNavActive(pathname, "/") ? "text-[#34D399] font-bold" : "text-[#9FB3AA]"
            }`}
          >
            <LayoutDashboard className="w-5 h-5" strokeWidth={1.75} />
            <span>Home</span>
          </Link>

          <Link
            href="/vault"
            aria-current={isNavActive(pathname, "/vault") ? "page" : undefined}
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[11px] font-medium ${
              isNavActive(pathname, "/vault")
                ? "text-[#34D399] font-bold"
                : "text-[#9FB3AA]"
            }`}
          >
            <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />
            <span>Budgets</span>
          </Link>

          <Link
            href="/links"
            aria-current={isNavActive(pathname, "/links") ? "page" : undefined}
            onClick={() => haptic("medium")}
            className="flex flex-col items-center justify-center -mt-5"
          >
            <span
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg border-2 border-[#050908] transition ${
                isNavActive(pathname, "/links")
                  ? "bg-[#34D399] text-[#050908]"
                  : "bg-[#10B981] text-[#050908]"
              }`}
            >
              <Plus className="w-6 h-6" strokeWidth={2.4} />
            </span>
            <span className="text-[11px] font-bold text-[#F3F7F5] mt-1">
              Links
            </span>
          </Link>

          <Link
            href="/rails"
            aria-current={isNavActive(pathname, "/rails") ? "page" : undefined}
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[11px] font-medium ${
              isNavActive(pathname, "/rails")
                ? "text-[#34D399] font-bold"
                : "text-[#9FB3AA]"
            }`}
          >
            <Globe className="w-5 h-5" strokeWidth={1.75} />
            <span>Rates</span>
          </Link>

          <Link
            href="/telegram"
            aria-current={isNavActive(pathname, "/telegram") ? "page" : undefined}
            onClick={() => haptic("light")}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[11px] font-medium ${
              isNavActive(pathname, "/telegram")
                ? "text-[#34D399] font-bold"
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
