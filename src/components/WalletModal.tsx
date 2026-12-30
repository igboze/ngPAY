"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  Wallet,
  ExternalLink,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Droplets,
  HelpCircle,
  ChevronDown,
  ShieldCheck,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { useStellarWallet } from "./WalletProvider";
import { useCurrency } from "./CurrencyProvider";
import { humanizeError } from "@/lib/human-errors";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export function WalletModal() {
  const {
    walletModalOpen,
    closeWalletModal,
    walletOptions,
    connectWalletById,
    createDemoWallet,
    connecting,
    walletError,
  } = useStellarWallet();
  const { formatDualFiatFromXlm } = useCurrency();
  const [showNoWalletGuide, setShowNoWalletGuide] = useState(false);

  useEffect(() => {
    if (!walletModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeWalletModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [walletModalOpen, closeWalletModal]);

  if (!walletModalOpen) return null;

  const friendlyErr = walletError
    ? humanizeError(walletError, { surface: "wallet" })
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      onClick={closeWalletModal}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0B1210] border-t sm:border border-white/[0.12] shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2.5 pb-1 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-white/15 mx-auto" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-8 h-8 shrink-0" />
            <div>
              <h2
                id="wallet-modal-title"
                className="font-extrabold text-base text-[#F3F7F5]"
              >
                Connect a Stellar Wallet
              </h2>
              <p className="text-xs text-[#9FB3AA]">
                {STELLAR_CONFIG.isTestnet
                  ? "Stellar Testnet demo — no real funds move."
                  : "Approve transactions directly from your wallet."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeWalletModal}
            aria-label="Close wallet modal"
            className="p-2 rounded-xl bg-[#050908] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* One-line why */}
          <div className="rounded-xl bg-[#050908] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#9FB3AA] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
            <span>
              <strong className="text-[#F3F7F5]">Why connect?</strong> Your
              wallet signs approvals so only you can move money. ngPAY Orbit
              never asks for your recovery phrase.
            </span>
          </div>

          {friendlyErr && (
            <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-3 text-xs text-[#F87171] space-y-1">
              <div className="flex items-start gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{friendlyErr.message}</span>
              </div>
              <p className="text-[#F3F7F5]/85 pl-6">{friendlyErr.nextStep}</p>
            </div>
          )}

          {/* Fastest Option (Testnet only): Instant Free Testnet Demo Wallet */}
          {STELLAR_CONFIG.isTestnet && (
            <div className="rounded-2xl p-4 bg-[#10B981]/12 border border-[#10B981]/40 space-y-2.5">
              <button
                type="button"
                disabled={connecting}
                onClick={createDemoWallet}
                className="w-full min-h-[48px] text-left flex items-center justify-between gap-3 cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#10B981] text-[#050908] flex items-center justify-center shrink-0">
                    <Droplets className="w-5 h-5" strokeWidth={2} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#F3F7F5]">
                      Try Instant Free Testnet Wallet
                    </div>
                    <div className="text-xs text-[#9FB3AA]">
                      Includes ≈ {formatDualFiatFromXlm(10000)} (10,000 test XLM)
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#34D399] shrink-0" />
              </button>
              <p className="text-[11px] text-[#9FB3AA] border-t border-white/[0.08] pt-2 leading-relaxed">
                <strong className="text-[#F59E0B]">Demo limits:</strong> Testnet
                only (no real money). This temporary key lives only in this
                browser session (sessionStorage) and is gone when the session
                ends — never use a demo wallet for real funds.
              </p>
            </div>
          )}

          {/* "I don't have a Stellar wallet" 2-minute guide */}
          <div className="rounded-2xl bg-[#050908] border border-white/[0.1] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowNoWalletGuide((v) => !v)}
              className="w-full min-h-[44px] px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-[#F3F7F5] hover:bg-white/[0.03] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-[#F59E0B]" />
                I don&apos;t have a Stellar wallet yet (2-min guide)
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#9FB3AA] transition-transform ${
                  showNoWalletGuide ? "rotate-180" : ""
                }`}
              />
            </button>
            {showNoWalletGuide && (
              <div className="px-4 pb-4 pt-1 border-t border-white/[0.06] space-y-2.5 text-xs text-[#9FB3AA] leading-relaxed">
                <p>
                  A Stellar wallet is a free app that holds your digital dollars
                  and lets you approve payments with one click — like a mobile
                  banking PIN you control.
                </p>
                <ol className="list-decimal pl-4 space-y-1.5 text-[#F3F7F5]/90">
                  <li>
                    <strong className="text-[#F3F7F5]">Fastest (no install):</strong>{" "}
                    Tap <strong>Try Instant Free Testnet Wallet</strong> above
                    to test everything with play money, or use{" "}
                    <strong>Albedo</strong> below (runs in a browser tab).
                  </li>
                  <li>
                    <strong className="text-[#F3F7F5]">Browser extension (2 min):</strong>{" "}
                    Install{" "}
                    <a
                      href="https://www.freighter.app/"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#38BDF8] hover:underline"
                    >
                      Freighter
                    </a>{" "}
                    (official Stellar wallet), save your recovery phrase offline,
                    and switch its network to{" "}
                    <span className="font-mono text-[#F3F7F5]">Testnet</span>.
                  </li>
                  <li>
                    <strong className="text-[#F3F7F5]">Return here &amp; tap Connect:</strong>{" "}
                    New Testnet wallets are topped up automatically with free
                    test XLM on first use.
                  </li>
                </ol>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 pt-1">
            <div className="h-px flex-1 bg-white/[0.08]" />
            <span className="mono-label text-[#9FB3AA]">
              Or Use Your Stellar Wallet
            </span>
            <div className="h-px flex-1 bg-white/[0.08]" />
          </div>

          <div className="space-y-2">
            {walletOptions.map((opt) => (
              <div
                key={opt.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#050908] border border-white/[0.08] hover:border-[#10B981]/35 px-3 py-2.5 sm:px-3.5 sm:py-3 transition overflow-hidden"
              >
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => connectWalletById(opt.id)}
                  className="flex-1 min-w-0 min-h-[38px] flex items-center justify-between gap-2 sm:gap-3 text-left cursor-pointer disabled:opacity-50"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-lg bg-[#0B1210] border border-white/[0.08] flex items-center justify-center text-[#34D399] shrink-0">
                      <Wallet className="w-4 h-4" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm text-[#F3F7F5] flex items-center gap-2 min-w-0">
                        <span className="truncate">{opt.name}</span>
                        {opt.available && !opt.webBased && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#34D399] shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            READY
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#9FB3AA] truncate">
                        {opt.subtitle}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-[#10B981] shrink-0">
                    {connecting ? "..." : "Connect"}
                  </span>
                </button>

                {!opt.available && !opt.webBased && (
                  <a
                    href={opt.installUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={`Install ${opt.name}`}
                    className="p-2 rounded-lg text-[#9FB3AA] hover:text-[#34D399] hover:bg-white/[0.05] shrink-0 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            ))}
          </div>

          <p className="text-xs text-[#9FB3AA] text-center pt-1">
            Using an extension? Make sure its network is set to{" "}
            <span className="font-mono text-[#F3F7F5]">Stellar Testnet</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
