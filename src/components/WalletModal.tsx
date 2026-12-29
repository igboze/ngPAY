"use client";

import React, { useEffect } from "react";
import {
  X,
  Wallet,
  ExternalLink,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Droplets,
} from "lucide-react";
import { BrandMark } from "./BrandMark";
import { useStellarWallet } from "./WalletProvider";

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

  useEffect(() => {
    if (!walletModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeWalletModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [walletModalOpen, closeWalletModal]);

  if (!walletModalOpen) return null;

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
        <div className="px-6 py-4 sm:py-5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-8 h-8 shrink-0" />
            <div>
              <h2
                id="wallet-modal-title"
                className="font-extrabold text-base text-[#F3F7F5]"
              >
                Connect a Stellar Wallet
              </h2>
              <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#34D399]">
                Stellar Testnet · Instant Signing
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
        <div className="p-5 sm:p-6 space-y-4 max-h-[78vh] overflow-y-auto">
          {walletError && (
            <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-3 text-xs text-[#F87171] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{walletError}</span>
            </div>
          )}

          {/* Fastest Option: Instant Free Testnet Wallet */}
          <button
            type="button"
            disabled={connecting}
            onClick={createDemoWallet}
            className="w-full min-h-[56px] text-left rounded-2xl p-4 bg-[#10B981]/12 hover:bg-[#10B981]/20 border border-[#10B981]/40 transition flex items-center justify-between gap-3 cursor-pointer disabled:opacity-50"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#10B981] text-[#050908] flex items-center justify-center shrink-0">
                <Droplets className="w-5 h-5" strokeWidth={2} />
              </div>
              <div>
                <div className="font-bold text-sm text-[#F3F7F5]">
                  Create Instant Free Testnet Wallet
                </div>
                <div className="text-xs text-[#9FB3AA]">
                  10,000 Testnet XLM included · Works on Web, Mobile &amp; Telegram
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#34D399] shrink-0" />
          </button>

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
                  className="flex-1 min-w-0 min-h-[36px] flex items-center justify-between gap-2 sm:gap-3 text-left cursor-pointer disabled:opacity-50"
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
                            DETECTED
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#9FB3AA] truncate">
                        {opt.subtitle}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[#10B981] shrink-0">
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

          <p className="text-[11px] text-[#9FB3AA] text-center pt-1">
            Make sure your wallet extension is switched to{" "}
            <span className="font-mono text-[#F3F7F5]">Stellar Testnet</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
