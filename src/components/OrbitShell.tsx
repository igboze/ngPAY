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
  AlertTriangle,
  LifeBuoy,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { WalletModal } from "./WalletModal";
import { useStellarWallet } from "./WalletProvider";
import { useTelegram } from "./TelegramProvider";
import { usePwa } from "./PwaManager";
import { useCurrency } from "./CurrencyProvider";
import { shortenStellar } from "@/lib/format";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

// One order + one set of labels for desktop, tablet, and mobile nav.
// Human labels first; shortLabel keeps the mobile tab bar readable.
const NAV_ITEMS = [
  { href: "/", label: "Home", shortLabel: "Home", icon: LayoutDashboard },
  { href: "/links", label: "My Links", shortLabel: "My Links", icon: Link2 },
  { href: "/vault", label: "Family Allowance", shortLabel: "Family", icon: ShieldCheck },
  { href: "/rails", label: "Send & Cash Out", shortLabel: "Cash Out", icon: Globe },
  { href: "/telegram", label: "Telegram", shortLabel: "Telegram", icon: Send },
  { href: "/support", label: "Help", shortLabel: "Help", icon: LifeBuoy },
];

const TRUST_LINKS = [
  { href: "/about", label: "About & safety" },
  { href: "/fees", label: "Fees" },
  { href: "/support", label: "Help" },
  { href: "/pilot", label: "Join the pilot" },
  { href: "/judge", label: "Watch a demo payment" },
  { href: "/developers", label: "For developers" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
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
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-[#10B981] focus:text-[#050908] focus:font-bold focus:text-sm"
      >
        Skip to main content
      </a>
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
                Demo mode — practice money.
              </span>
              <span className="hidden sm:inline text-[#9FB3AA]">
                No real funds move yet, and nothing can charge your bank or card.
              </span>
            </div>
            <Link
              href="/about"
              className="text-xs font-semibold text-[#34D399] hover:underline shrink-0 inline-flex items-center min-h-[44px] px-1 -my-2"
            >
              What this means →
            </Link>
          </div>
        </div>
      )}

      {/* Clean User-Centric App Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#050908]/94 border-b border-white/[0.08] pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <Link
            href="/"
            aria-label="ngPAY Orbit home"
            className="flex items-center gap-2 sm:gap-2.5 shrink-0 min-h-[44px]"
          >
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
              <div className="text-[11px] text-[#9FB3AA] mt-0.5 hidden sm:block">
                Get paid. Your money sorts itself.
              </div>
            </div>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden xl:flex items-center gap-1 bg-[#0B1210] border border-white/[0.08] rounded-full p-1"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => haptic("light")}
                  className={`flex items-center gap-1.5 px-3 min-h-[44px] rounded-full text-sm font-medium transition whitespace-nowrap ${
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
                  aria-pressed={currency === cur}
                  aria-label={`Display currency: ${cur}`}
                  title={`Display currency: ${cur}`}
                  onClick={() => {
                    haptic("light");
                    setCurrency(cur);
                  }}
                  className={`px-2.5 min-h-[44px] min-w-[44px] rounded-lg font-bold cursor-pointer transition ${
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
                title="Install the ngPAY Orbit web app — no app store needed"
                aria-label="Install the ngPAY Orbit web app — no app store needed"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 min-h-[44px] rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-[#F3F7F5] cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-[#34D399]" />
                <span className="hidden xl:inline">Install app</span>
              </button>
            )}

            {publicKey ? (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={openWalletModal}
                  title={
                    canSign
                      ? `Your ${walletMode === "demo" ? "demo wallet" : "wallet"} — tap to switch`
                      : "Tap to switch wallet"
                  }
                  className="px-2 sm:px-2.5 min-h-[44px] rounded-xl bg-[#0B1210] hover:bg-white/[0.05] border border-[#10B981]/30 text-[11px] sm:text-xs font-mono flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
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
                    title="Add free practice money"
                    aria-label="Add free practice money"
                    className="w-11 h-11 inline-flex items-center justify-center rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#34D399] cursor-pointer shrink-0"
                  >
                    <Droplets className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                )}
                <button
                  onClick={() => {
                    haptic("light");
                    disconnect();
                  }}
                  title="Sign out"
                  aria-label="Sign out"
                  className="w-11 h-11 inline-flex items-center justify-center rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer shrink-0"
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
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 min-h-[44px] rounded-full bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs sm:text-sm cursor-pointer transition whitespace-nowrap shrink-0"
              >
                <Wallet className="w-4 h-4" strokeWidth={2} />
                <span>Connect wallet</span>
              </button>
            )}
          </div>
        </div>

        {/* Tablet nav bar (md..lg) so medium screens also keep full navigation */}
        <nav
          aria-label="Tablet navigation"
          className="hidden md:flex xl:hidden items-center justify-center gap-1 px-4 pb-2.5 flex-wrap"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => haptic("light")}
                className={`flex items-center gap-1.5 px-3 min-h-[44px] rounded-full text-xs font-medium transition ${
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

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-9"
      >
        {children}
      </main>

      {/* Trust & Compliance Footer (visible on both desktop and mobile above bottom nav) */}
      <footer className="border-t border-white/[0.08] py-6 mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#9FB3AA]">
            <div className="flex items-center gap-2.5">
              <BrandMark className="w-5 h-5 shrink-0" />
              <span>
                <strong className="text-[#F3F7F5]">ngPAY Orbit</strong> — Get
                paid. Your money sorts itself.{" "}
                {STELLAR_CONFIG.isTestnet
                  ? "Demo mode: practice money, no real funds move yet."
                  : "Built on Stellar."}{" "}
                Use it on the web or in Telegram — same account, same pockets.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              {TRUST_LINKS.map((item) => {
                const active = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex items-center min-h-[44px] px-1 transition ${
                      active
                        ? "text-[#34D399] font-bold underline underline-offset-4"
                        : "text-[#9FB3AA] hover:text-[#34D399]"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              <a
                href="https://stellar.expert/explorer/testnet"
                target="_blank"
                rel="noreferrer"
                className="font-mono text-[11px] text-[#38BDF8] hover:underline inline-flex items-center min-h-[44px] px-1"
              >
                Check demo receipts
              </a>
            </div>
          </div>
          <p className="text-[11px] text-[#9FB3AA] leading-relaxed">
            Our official Telegram:{" "}
            <a
              href={`https://t.me/${STELLAR_CONFIG.officialTelegramHandle}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[#34D399] hover:underline"
            >
              @{STELLAR_CONFIG.officialTelegramHandle}
            </a>
            . We will never ask for your recovery phrase or secret key — anyone who does is not us.
          </p>
        </div>
      </footer>

      {/* Mobile bottom tab bar — same order and labels as desktop nav */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B1210]/96 backdrop-blur-xl border-t border-white/[0.1] px-2 pt-1.5 pb-[calc(0.55rem+env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-6 gap-0.5 max-w-lg mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => haptic("light")}
                className={`flex flex-col items-center justify-center gap-1 min-h-[52px] py-1.5 rounded-xl text-[10px] font-medium text-center ${
                  active ? "text-[#34D399] font-bold" : "text-[#9FB3AA]"
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={1.75} />
                <span>{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
