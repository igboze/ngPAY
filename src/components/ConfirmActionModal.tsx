"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  ShieldCheck,
  X,
  Activity,
} from "lucide-react";
import { STELLAR_CONFIG } from "@/lib/stellar-config";
import { shortenStellar } from "@/lib/format";
import { useStellarWallet } from "./WalletProvider";
import { useCurrency } from "./CurrencyProvider";

export interface ConfirmDetailRow {
  label: string;
  value: string;
  subvalue?: string;
  mono?: boolean;
  accent?: "emerald" | "amber" | "danger";
}

export interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  recipientAddress?: string;
  recipientLabel?: string;
  amountFiat: string;
  amountCrypto: string;
  feeFiat: string;
  feeCrypto: string;
  totalFiat: string;
  totalCrypto: string;
  extraRows?: ConfirmDetailRow[];
  /** Optional Soroban contract call params to run a live pre-sign RPC simulation preview */
  simulationParams?: Record<string, unknown> | null;
  confirmLabel?: string;
  busy?: boolean;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Mandatory pre-sign confirmation dialog shown before ANY value-moving action.
 * Displays fiat + crypto amounts, copyable recipient address, live Soroban RPC
 * simulation preview & fee breakdown, total, and Testnet safety disclosure.
 */
export function ConfirmActionModal({
  open,
  title,
  subtitle,
  recipientAddress,
  recipientLabel,
  amountFiat,
  amountCrypto,
  feeFiat,
  feeCrypto,
  totalFiat,
  totalCrypto,
  extraRows = [],
  simulationParams = null,
  confirmLabel = "Yes, go ahead",
  busy = false,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmActionModalProps) {
  const { canSign, previewContractFee } = useStellarWallet();
  const { formatPrimaryFiat } = useCurrency();

  const [copiedAddr, setCopiedAddr] = useState(false);
  const [simState, setSimState] = useState<{
    status: "idle" | "checking" | "ok" | "error";
    feeXlm?: number;
    error?: string;
  }>({ status: "idle" });

  useEffect(() => {
    if (!open) {
      setSimState({ status: "idle" });
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  const simKey = simulationParams ? JSON.stringify(simulationParams) : "";

  useEffect(() => {
    if (!open || !simulationParams || !canSign) {
      setSimState({ status: "idle" });
      return;
    }
    let cancelled = false;
    setSimState({ status: "checking" });
    previewContractFee(simulationParams).then((res) => {
      if (cancelled) return;
      if (res.ok && typeof res.feeXlm === "number") {
        setSimState({ status: "ok", feeXlm: res.feeXlm });
      } else {
        setSimState({ status: "error", error: res.error });
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, simKey, canSign]);

  if (!open) return null;

  const displayFeeCrypto =
    simState.status === "ok" && simState.feeXlm !== undefined
      ? `${simState.feeXlm.toFixed(5)} XLM (checked just now)`
      : feeCrypto;
  const displayFeeFiat =
    simState.status === "ok" && simState.feeXlm !== undefined
      ? formatPrimaryFiat(simState.feeXlm)
      : feeFiat;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0B1210] border-t sm:border border-white/[0.12] shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-2.5 pb-1 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-white/15 mx-auto" />
        </div>

        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                danger
                  ? "bg-[#F87171]/15 text-[#F87171]"
                  : "bg-[#10B981]/15 text-[#34D399]"
              }`}
            >
              {danger ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <ShieldCheck className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2
                id="confirm-action-title"
                className="font-extrabold text-base text-[#F3F7F5]"
              >
                {title}
              </h2>
              {subtitle && <p className="text-xs text-[#9FB3AA]">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Go back"
            className="p-2 rounded-xl bg-[#050908] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {STELLAR_CONFIG.isTestnet && (
            <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 px-3.5 py-2.5 text-xs text-[#F59E0B] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                <strong>Practice money — no real money moves.</strong> You are
                trying this out with free practice tokens.
              </span>
            </div>
          )}

          {recipientAddress && (
            <div className="rounded-xl bg-[#050908] border border-white/[0.08] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-[#9FB3AA]">
                <span>
                  {recipientLabel ||
                    "Check this is the right person before you continue"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(recipientAddress);
                    setCopiedAddr(true);
                    setTimeout(() => setCopiedAddr(false), 1500);
                  }}
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-[#34D399] hover:text-[#10B981] cursor-pointer shrink-0"
                >
                  {copiedAddr ? (
                    <>
                      <Check className="w-3 h-3" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy address
                    </>
                  )}
                </button>
              </div>
              <div className="font-mono text-sm font-bold text-[#F3F7F5]">
                {shortenStellar(recipientAddress, 6)}
              </div>
              <div className="font-mono text-[11px] text-[#9FB3AA] break-all">
                {recipientAddress}
              </div>
            </div>
          )}

          {/* Live Pre-Sign Simulation Preview Badge */}
          {simState.status !== "idle" && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 border ${
                simState.status === "ok"
                  ? "bg-[#10B981]/10 border-[#10B981]/30 text-[#34D399]"
                  : simState.status === "error"
                    ? "bg-[#F87171]/10 border-[#F87171]/35 text-[#F87171]"
                    : "bg-[#050908] border-white/[0.08] text-[#9FB3AA]"
              }`}
            >
              <Activity className="w-4 h-4 shrink-0" />
              <span>
                {simState.status === "checking"
                  ? "Checking this will go through…"
                  : simState.status === "ok"
                    ? "Looks good — ready when you are."
                    : simState.error ||
                      "We could not check this in advance — go back and try again, or continue only if the details above look right."}
              </span>
            </div>
          )}

          <div className="rounded-xl bg-[#050908] border border-white/[0.08] divide-y divide-white/[0.06] text-xs">
            <div className="p-3.5 flex items-baseline justify-between gap-3">
              <span className="text-[#9FB3AA]">Amount</span>
              <div className="text-right font-mono">
                <div className="font-bold text-sm text-[#F3F7F5]">
                  {amountFiat}
                </div>
                <div className="text-[11px] text-[#9FB3AA]">{amountCrypto}</div>
              </div>
            </div>

            {extraRows.map((row) => (
              <div
                key={row.label}
                className="p-3.5 flex items-baseline justify-between gap-3"
              >
                <span className="text-[#9FB3AA]">{row.label}</span>
                <div
                  className={`text-right ${row.mono ? "font-mono" : ""} ${
                    row.accent === "emerald"
                      ? "text-[#34D399]"
                      : row.accent === "amber"
                        ? "text-[#F59E0B]"
                        : row.accent === "danger"
                          ? "text-[#F87171]"
                          : "text-[#F3F7F5]"
                  }`}
                >
                  <div className="font-semibold">{row.value}</div>
                  {row.subvalue && (
                    <div className="text-[11px] text-[#9FB3AA] font-mono">
                      {row.subvalue}
                    </div>
                  )}
                </div>
              </div>
            ))}

            <div className="p-3.5 flex items-baseline justify-between gap-3">
              <span className="text-[#9FB3AA]">
                Tiny network fee{" "}
                <span className="text-[11px]">(ngPAY charges $0)</span>
              </span>
              <div className="text-right font-mono">
                <div className="text-[#F3F7F5]">{displayFeeFiat}</div>
                <div className="text-[11px] text-[#9FB3AA]">
                  {displayFeeCrypto}
                </div>
              </div>
            </div>

            <div className="p-3.5 flex items-baseline justify-between gap-3 bg-[#0B1210]/60">
              <span className="font-bold text-[#F3F7F5]">
                Total leaving your wallet
              </span>
              <div className="text-right font-mono">
                <div className="font-extrabold text-base text-[#34D399]">
                  {totalFiat}
                </div>
                <div className="text-[11px] text-[#9FB3AA]">{totalCrypto}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#050908] hover:bg-white/[0.06] border border-white/[0.12] text-sm font-semibold text-[#F3F7F5] cursor-pointer disabled:opacity-45"
            >
              Go back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`min-h-[46px] px-4 py-2.5 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 transition ${
                danger
                  ? "bg-[#F87171] hover:bg-[#F87171]/90 text-[#050908]"
                  : "bg-[#10B981] hover:bg-[#34D399] text-[#050908]"
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {busy ? "Approving…" : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
