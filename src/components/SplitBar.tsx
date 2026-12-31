"use client";

import React from "react";

export interface SplitBarProps {
  /** Percentage 0–100 (or auto-normalized if sum !== 100) */
  walletPct: number;
  yieldPct: number;
  spendPct: number;
  compact?: boolean;
  /** Life-bucket label for the middle pocket. "SAVE" — no yield is promised. */
  savingsLabel?: string;
  amounts?: {
    wallet?: string;
    yield?: string;
    spend?: string;
  };
}

/**
 * ngPAY Orbit signature Split Bar (BRAND.md §5):
 * Proportional Signal Emerald (#10B981), Mint (#34D399), and Solar Amber (#F59E0B)
 * segments with JetBrains Mono labels.
 */
export function SplitBar({
  walletPct,
  yieldPct,
  spendPct,
  compact = false,
  savingsLabel = "SAVE",
  amounts,
}: SplitBarProps) {
  const sum = Math.max(1, walletPct + yieldPct + spendPct);
  const w = Math.round((walletPct / sum) * 100);
  const y = Math.round((yieldPct / sum) * 100);
  const s = Math.max(0, 100 - w - y);

  return (
    <div className="space-y-2">
      <div
        className={`w-full overflow-hidden rounded-full bg-[#050908] border border-white/[0.08] flex ${
          compact ? "h-2.5" : "h-3"
        }`}
        role="img"
        aria-label={`How it splits: ${w}% Spend, ${y}% ${savingsLabel}, ${s}% Send home`}
      >
        {w > 0 && (
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${w}%`, backgroundColor: "#10B981" }}
          />
        )}
        {y > 0 && (
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${y}%`, backgroundColor: "#34D399" }}
          />
        )}
        {s > 0 && (
          <div
            className="h-full transition-all duration-300"
            style={{ width: `${s}%`, backgroundColor: "#F59E0B" }}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 font-mono text-xs tracking-[0.06em] uppercase">
        <span className="inline-flex items-center gap-1.5 text-[#F3F7F5]">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: "#10B981" }}
          />
          <span>
            {w}% SPEND{amounts?.wallet ? ` · ${amounts.wallet}` : ""}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#34D399]">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: "#34D399" }}
          />
          <span>
            {y}% {savingsLabel}
            {amounts?.yield ? ` · ${amounts.yield}` : ""}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-[#F59E0B]">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: "#F59E0B" }}
          />
          <span>
            {s}% SEND HOME{amounts?.spend ? ` · ${amounts.spend}` : ""}
          </span>
        </span>
      </div>
    </div>
  );
}
