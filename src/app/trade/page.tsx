"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  TrendingUp,
  Search,
  Sparkles,
  CreditCard,
  Building2,
  Wallet,
  ExternalLink,
  Download,
  AlertCircle,
  CheckCircle2,
  FlaskConical,
} from "lucide-react";
import { useNgpayAuth } from "@/components/Providers";
import { CandleChart } from "@/components/CandleChart";
import {
  formatCompactUsd,
  formatNgn,
  formatTokenPrice,
  formatUsd,
  shortenAddress,
} from "@/lib/format";
import type {
  TerminalCandle,
  TerminalHolder,
  TerminalToken,
  TerminalTrade,
} from "@/lib/terminal";

interface LeaderboardReceipt {
  id: string;
  symbol: string;
  side: string;
  usdAmount: number;
  ngnEquivalent?: number | null;
  txSignature: string;
  paidWithNaira: boolean;
  sweptToCardId?: string | null;
  cashedOutToNgn: boolean;
  createdAt: string;
  user: {
    ngpayHandle?: string | null;
    solanaAddress?: string | null;
    ngpayTier: string;
  };
}

export default function TradePage() {
  const { authenticated, login, solanaAddress, signSolanaTxBase64, apiFetch } =
    useNgpayAuth();

  const [tokens, setTokens] = useState<TerminalToken[]>([]);
  const [filterTab, setFilterTab] = useState<"all" | "stocks" | "trending" | "new">("all");
  const [searchQ, setSearchQ] = useState("");
  const [selectedMint, setSelectedMint] = useState<string>("");
  const [tf, setTf] = useState<"1m" | "5m" | "15m" | "1h" | "4h" | "1D">("15m");
  const [detail, setDetail] = useState<{
    token: TerminalToken;
    candles: TerminalCandle[];
    trades: TerminalTrade[];
    holders: TerminalHolder[];
    configured: boolean;
  } | null>(null);

  // Trade Execution State
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [buyCurrency, setBuyCurrency] = useState<"USDC" | "NGN">("NGN");
  const [sellDestination, setSellDestination] = useState<"wallet" | "card" | "ngn">("card");
  const [amountInput, setAmountInput] = useState<number>(25000); // ₦25,000 default for Naira buy
  const [ngnOnRate, setNgnOnRate] = useState(1580);
  const [ngnOffRate, setNgnOffRate] = useState(1555);
  const [quote, setQuote] = useState<{
    amountOut: string;
    feeOut: string;
    partnerFee: string;
    route?: string[];
  } | null>(null);

  const [cards, setCards] = useState<Array<{ id: string; vibedCardId: string; label: string }>>([]);
  const [sweepCardId, setSweepCardId] = useState("");
  const [savedBanks, setSavedBanks] = useState<
    Array<{ id: string; bankId: string; bankName: string; accountNumber: string; accountName: string }>
  >([]);
  const [selectedBankId, setSelectedBankId] = useState("");

  const [pendingNairaOrder, setPendingNairaOrder] = useState<{
    id: string;
    ngnAmount: number;
    usdcAmount: number;
    depositAccount?: string | null;
    depositBank?: string | null;
    depositName?: string | null;
    status: string;
  } | null>(null);

  const [lastTx, setLastTx] = useState<{
    signature: string;
    symbol: string;
    side: "buy" | "sell";
    usdAmount: number;
    paidWithNaira: boolean;
  } | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardReceipt[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    const res = await fetch("/api/terminal?action=tokens");
    const data = await res.json();
    if (data?.tokens?.length) {
      setTokens(data.tokens);
      setSelectedMint((prev) => prev || data.tokens[0].mint);
    }
  }, []);

  const loadDetail = useCallback(async (mint: string, timeframe: typeof tf) => {
    if (!mint) return;
    const res = await fetch(
      `/api/terminal?action=detail&mint=${encodeURIComponent(mint)}&tf=${timeframe}`
    );
    const data = await res.json();
    if (data?.token) {
      setDetail(data);
    }
  }, []);

  const loadLeaderboard = useCallback(async () => {
    fetch("/api/terminal?action=leaderboard")
      .then((r) => r.json())
      .then((d) => {
        if (d?.receipts) setLeaderboard(d.receipts);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadTokens();
    loadLeaderboard();
    fetch("/api/pricing")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ngn?.onRampRate) setNgnOnRate(d.ngn.onRampRate);
        if (d?.ngn?.offRampRate) setNgnOffRate(d.ngn.offRampRate);
      })
      .catch(() => {});
  }, [loadTokens, loadLeaderboard]);

  useEffect(() => {
    if (selectedMint) loadDetail(selectedMint, tf);
  }, [selectedMint, tf, loadDetail]);

  useEffect(() => {
    if (!authenticated) return;
    apiFetch("/api/cards")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.cards?.length) {
          setCards(d.cards);
          setSweepCardId((prev) => prev || d.cards[0].vibedCardId);
        }
      })
      .catch(() => {});

    apiFetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.savedBanks?.length) {
          setSavedBanks(d.savedBanks);
          setSelectedBankId((prev) => prev || d.savedBanks[0].id);
        }
      })
      .catch(() => {});
  }, [authenticated, apiFetch]);

  // Search handler
  const handleSearch = async (q: string) => {
    setSearchQ(q);
    if (q.trim().length < 2) {
      loadTokens();
      return;
    }
    const res = await fetch(
      `/api/terminal?action=search&q=${encodeURIComponent(q.trim())}`
    );
    const data = await res.json();
    if (data?.tokens) setTokens(data.tokens);
  };

  // Compute USD amount from Naira or USDC input
  const effectiveUsd =
    side === "buy" && buyCurrency === "NGN"
      ? Number((amountInput / ngnOnRate).toFixed(2))
      : Number(amountInput);

  // Fetch live quote when parameters change
  useEffect(() => {
    if (!selectedMint || selectedMint === "NGPAY_LAUNCHPAD_SOON" || effectiveUsd < 1) {
      setQuote(null);
      return;
    }
    const wallet =
      solanaAddress || "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/terminal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "quote",
            wallet,
            mint: selectedMint,
            side,
            ...(side === "buy"
              ? { usd: Math.min(10000, Math.max(1, effectiveUsd)) }
              : {
                  amount: String(
                    Math.max(
                      1,
                      Math.round(
                        effectiveUsd * 10 ** (detail?.token?.decimals || 6)
                      )
                    )
                  ),
                }),
          }),
        });
        const data = await res.json();
        if (res.ok && data.quote) setQuote(data.quote);
      } catch {
        // Ignore transient quote error
      }
    }, 350);
    return () => clearTimeout(t);
  }, [selectedMint, side, effectiveUsd, solanaAddress, detail?.token?.decimals]);

  // Execute Trade (USDC direct OR Trade-with-Naira via PAJ Cash!)
  const handleExecuteTrade = async () => {
    if (!authenticated) {
      login();
      return;
    }
    if (!detail?.token) return;
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      // Path A: BUY WITH NAIRA (₦ Bank Transfer via PAJ Cash -> Solana USDC -> Vibed Terminal!)
      if (side === "buy" && buyCurrency === "NGN") {
        const res = await apiFetch("/api/paj/orders", {
          method: "POST",
          body: JSON.stringify({
            direction: "onramp",
            purpose: "trade_with_naira",
            ngnAmount: Number(amountInput),
            pendingTradeMint: detail.token.mint,
            pendingTradeSym: detail.token.symbol,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(
            data?.error?.message ||
              "Verify your PAJ session on the Fund → Naira tab first to buy with Naira."
          );
          return;
        }
        setPendingNairaOrder(data.order);
        setNotice(
          `Naira Buy Order created! Transfer ${formatNgn(amountInput)} to the NUBAN below — once USDC lands, tap Execute Swap.`
        );
        return;
      }

      // Path B: Direct Solana Wallet Trade via Vibed Terminal (/build -> sign -> /submit)
      if (!solanaAddress) {
        setError("Connect your Solana wallet via Privy first.");
        return;
      }

      if (!detail.configured || detail.token.mint === "NGPAY_LAUNCHPAD_SOON") {
        setError(
          "Add your NEXT_PUBLIC_VIBED_TERMINAL_KEY (pk_term_...) in .env (and launch $NGPAY) to sign live mainnet trades."
        );
        return;
      }

      const buildRes = await apiFetch("/api/terminal", {
        method: "POST",
        body: JSON.stringify({
          action: "build",
          wallet: solanaAddress,
          mint: detail.token.mint,
          side,
          ...(side === "buy"
            ? { usd: effectiveUsd }
            : {
                amount: String(
                  Math.round(amountInput * 10 ** (detail.token.decimals || 6))
                ),
              }),
        }),
      });
      const built = await buildRes.json();
      if (!buildRes.ok || !built.transaction) {
        setError(built?.error?.message || "Could not build Solana trade transaction.");
        return;
      }

      const signedTx = await signSolanaTxBase64(built.transaction);

      const submitRes = await apiFetch("/api/terminal", {
        method: "POST",
        body: JSON.stringify({
          action: "submit",
          wallet: solanaAddress,
          mint: detail.token.mint,
          signed_transaction: signedTx,
          fingerprint: built.fingerprint,
          symbol: detail.token.symbol,
          tokenName: detail.token.name,
          side,
          usdAmount: effectiveUsd,
          ngnEquivalent: effectiveUsd * ngnOnRate,
          paidWithNaira: Boolean(pendingNairaOrder),
        }),
      });
      const submitted = await submitRes.json();
      if (!submitRes.ok) {
        setError(submitted?.error?.message || "Trade submission failed.");
        return;
      }

      setLastTx({
        signature: submitted.signature,
        symbol: detail.token.symbol,
        side,
        usdAmount: effectiveUsd,
        paidWithNaira: Boolean(pendingNairaOrder),
      });
      setPendingNairaOrder(null);
      setNotice(`Trade confirmed on Solana! Tx: ${shortenAddress(submitted.signature, 6)}`);
      loadLeaderboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Trade failed.");
    } finally {
      setBusy(false);
    }
  };

  // Post-Sell 1-Click Profit Sweep to Virtual Card or Naira Bank
  const handlePostSellSweep = async (dest: "card" | "ngn") => {
    if (!lastTx) return;
    setError(null);
    setNotice(null);

    if (dest === "card") {
      if (!sweepCardId) {
        setError("Issue an ngPAY virtual card first to sweep profits onto it.");
        return;
      }
      const res = await apiFetch(`/api/cards/${sweepCardId}/topup`, {
        method: "POST",
        body: JSON.stringify({
          amountUsd: Math.max(5, Math.floor(lastTx.usdAmount * 0.5)),
          mode: "self_pay",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || "Could not create profit-to-card sweep.");
        return;
      }
      await apiFetch("/api/terminal", {
        method: "POST",
        body: JSON.stringify({
          action: "record_receipt",
          mint: selectedMint,
          symbol: lastTx.symbol,
          side: "sell",
          usdAmount: lastTx.usdAmount,
          txSignature: lastTx.signature,
          sweptToCardId: sweepCardId,
        }),
      });
      setNotice("Profit-to-Virtual-Card checkout created! Open Vibed Checkout or scan QR on Cards tab.");
    } else {
      const bank = savedBanks.find((b) => b.id === selectedBankId);
      if (!bank) {
        setError("Save & verify a Nigerian bank account on the Fund → Naira tab first.");
        return;
      }
      const res = await apiFetch("/api/paj/orders", {
        method: "POST",
        body: JSON.stringify({
          direction: "offramp",
          purpose: "profit_cashout",
          usdcAmount: Math.max(5, lastTx.usdAmount),
          bankId: bank.bankId,
          bankName: bank.bankName,
          accountNumber: bank.accountNumber,
          accountName: bank.accountName,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setError(d?.error?.message || "Could not initiate PAJ Naira cash-out.");
        return;
      }
      setNotice(`Cash-out to ${bank.bankName} (${bank.accountName}) initiated via PAJ Cash!`);
    }
  };

  // Download Shareable Trade-to-Spend Flex Receipt PNG
  const downloadFlexReceipt = () => {
    const sym = lastTx?.symbol || detail?.token?.symbol || "NGPAY";
    const usd = lastTx?.usdAmount || effectiveUsd || 100;
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 500;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 900, 500);
    grad.addColorStop(0, "#05140E");
    grad.addColorStop(1, "#070B0A");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 900, 500);

    ctx.strokeStyle = "rgba(16,185,129,0.5)";
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, 860, 460);

    ctx.fillStyle = "#10B981";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText("ngPAY · AFRICA → GLOBAL ON SOLANA", 56, 86);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 64px sans-serif";
    ctx.fillText(`${side.toUpperCase()} $${sym}`, 56, 180);

    ctx.fillStyle = "#00E599";
    ctx.font = "bold 46px monospace";
    ctx.fillText(`${formatUsd(usd)}  (${formatNgn(usd * ngnOnRate)})`, 56, 255);

    ctx.fillStyle = "#D4D4D8";
    ctx.font = "24px sans-serif";
    ctx.fillText(
      buyCurrency === "NGN"
        ? "Traded directly with Naira (₦) via PAJ Cash + Vibed Terminal"
        : "Profit locked into ngPAY Virtual Card & Solana USDC",
      56,
      335
    );

    ctx.fillStyle = "#F59E0B";
    ctx.font = "bold 22px monospace";
    ctx.fillText("Powered by Vibed White-Label · $NGPAY", 56, 425);

    const a = document.createElement("a");
    a.download = `ngpay-receipt-${sym}.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
  };

  const filteredTokens = tokens.filter((t) => {
    if (filterTab === "stocks") return Boolean(t.stock);
    if (filterTab === "trending") return Boolean(t.trendingRank || t.isPinnedNgpay);
    if (filterTab === "new") return Boolean(t.listedAt || t.isPinnedNgpay);
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <TrendingUp className="w-7 h-7 text-emerald-400" />
            Trade &amp; Save Terminal · Trade with Naira (₦)
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Solana tokens, <strong>$NGPAY</strong>, &amp;{" "}
            <strong>Tokenized US Stocks</strong> — buy with ₦ or USDC, sweep
            profits straight to your virtual card or Nigerian bank.
          </p>
        </div>
        <button
          onClick={downloadFlexReceipt}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-amber-400" />
          Export X Flex Receipt PNG
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left: Token & US Stocks Market List */}
        <div className="lg:col-span-3 glass-panel rounded-2xl p-4 space-y-3 max-h-[680px] flex flex-col">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-2.5" />
            <input
              value={searchQ}
              onChange={(e) => handleSearch(e.target.value)}
              placeholder="Search token, stock, mint..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs outline-none focus:border-emerald-400"
            />
          </div>

          <div className="grid grid-cols-4 gap-1 text-[11px]">
            {[
              { id: "all" as const, label: "All" },
              { id: "stocks" as const, label: "US Stocks" },
              { id: "trending" as const, label: "Trending" },
              { id: "new" as const, label: "New" },
            ].map((tb) => (
              <button
                key={tb.id}
                onClick={() => setFilterTab(tb.id)}
                className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                  filterTab === tb.id
                    ? "bg-emerald-500 text-black"
                    : "bg-white/[0.04] text-zinc-400 hover:text-white"
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {filteredTokens.map((t) => {
              const active = t.mint === selectedMint;
              return (
                <button
                  key={t.mint}
                  onClick={() => setSelectedMint(t.mint)}
                  className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${
                    active
                      ? "bg-emerald-500/15 border-emerald-400/50"
                      : t.isPinnedNgpay
                        ? "bg-amber-500/[0.07] border-amber-500/25 hover:border-amber-400/50"
                        : "bg-black/25 border-white/[0.05] hover:border-white/15"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs text-white">
                          {t.symbol}
                        </span>
                        {t.isPinnedNgpay && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-400 text-black font-bold">
                            PINNED
                          </span>
                        )}
                        {t.stock && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold">
                            STOCK
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-zinc-500 truncate">
                        {t.name}
                      </div>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="text-xs font-bold text-white">
                        {formatTokenPrice(t.price)}
                      </div>
                      {t.change24h !== undefined && (
                        <div
                          className={`text-[10px] ${
                            t.change24h >= 0 ? "text-emerald-400" : "text-red-400"
                          }`}
                        >
                          {t.change24h >= 0 ? "+" : ""}
                          {t.change24h.toFixed(1)}%
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Interactive Candlestick Chart + Stats */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
          {detail?.token ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-extrabold">
                      {detail.token.symbol}
                    </h2>
                    <span className="text-xs text-zinc-400">
                      {detail.token.name}
                    </span>
                    {detail.token.stock && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 font-bold">
                        Tokenized US Stock
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-2xl font-extrabold font-mono text-white">
                      {formatTokenPrice(detail.token.price)}
                    </span>
                    <span className="text-xs font-mono text-zinc-400">
                      ≈ {formatNgn(detail.token.price * ngnOnRate)}
                    </span>
                  </div>
                </div>
                <div className="flex gap-1">
                  {(["1m", "5m", "15m", "1h", "4h", "1D"] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTf(t)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${
                        tf === t
                          ? "bg-emerald-500 text-black font-bold"
                          : "bg-white/[0.04] text-zinc-400 hover:text-white"
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <CandleChart candles={detail.candles} height={290} />

              <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                <div className="rounded-xl bg-black/40 p-2.5">
                  <div className="text-[10px] text-zinc-500">Market Cap</div>
                  <div className="font-bold mt-0.5">
                    {formatCompactUsd(detail.token.mcap)}
                  </div>
                </div>
                <div className="rounded-xl bg-black/40 p-2.5">
                  <div className="text-[10px] text-zinc-500">24h Volume</div>
                  <div className="font-bold mt-0.5">
                    {formatCompactUsd(detail.token.volume24h)}
                  </div>
                </div>
                <div className="rounded-xl bg-black/40 p-2.5">
                  <div className="text-[10px] text-zinc-500">Liquidity</div>
                  <div className="font-bold mt-0.5">
                    {formatCompactUsd(detail.token.liquidity)}
                  </div>
                </div>
              </div>

              {/* Latest Trades Preview */}
              <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                <div className="text-xs font-semibold text-zinc-400">
                  Latest On-Chain Trades
                </div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {detail.trades.slice(0, 6).map((tr) => (
                    <div
                      key={tr.id}
                      className="flex items-center justify-between text-[11px] font-mono"
                    >
                      <span
                        className={
                          tr.side === "buy" ? "text-emerald-400" : "text-red-400"
                        }
                      >
                        {tr.side.toUpperCase()} {formatUsd(tr.usd)}
                      </span>
                      <span className="text-zinc-500">
                        {shortenAddress(tr.wallet)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="py-20 text-center text-sm text-zinc-500">
              Loading Vibed Terminal market data…
            </div>
          )}
        </div>

        {/* Right: Trade Execution Panel (Buy with NGN/USDC + 3-Way Sell Payout) */}
        <div className="lg:col-span-4 space-y-4">
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-2 gap-1.5 bg-black/40 p-1 rounded-xl">
              <button
                onClick={() => {
                  setSide("buy");
                  setAmountInput(buyCurrency === "NGN" ? 25000 : 25);
                }}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  side === "buy" ? "bg-emerald-500 text-black" : "text-zinc-400"
                }`}
              >
                Buy {detail?.token?.symbol || ""}
              </button>
              <button
                onClick={() => {
                  setSide("sell");
                  setAmountInput(25);
                }}
                className={`py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  side === "sell" ? "bg-red-500 text-white" : "text-zinc-400"
                }`}
              >
                Sell &amp; Cash Out
              </button>
            </div>

            {side === "buy" ? (
              <>
                {/* USDC | NGN ₦ Toggle */}
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Pay With</span>
                  <div className="inline-flex rounded-lg bg-black/50 p-0.5 border border-white/10">
                    <button
                      onClick={() => {
                        setBuyCurrency("NGN");
                        setAmountInput(25000);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                        buyCurrency === "NGN"
                          ? "bg-emerald-500 text-black"
                          : "text-zinc-400"
                      }`}
                    >
                      ₦ Naira (PAJ)
                    </button>
                    <button
                      onClick={() => {
                        setBuyCurrency("USDC");
                        setAmountInput(25);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                        buyCurrency === "USDC"
                          ? "bg-white text-black"
                          : "text-zinc-400"
                      }`}
                    >
                      USDC (Solana)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    {buyCurrency === "NGN"
                      ? "Amount in Naira (₦ Bank Transfer)"
                      : "Amount in USDC (Solana)"}
                  </label>
                  <input
                    type="number"
                    min={buyCurrency === "NGN" ? 5000 : 1}
                    value={amountInput}
                    onChange={(e) => setAmountInput(Number(e.target.value))}
                    className="w-full px-3.5 py-3 rounded-xl bg-black/50 border border-white/10 text-lg font-mono font-extrabold outline-none focus:border-emerald-400"
                  />
                  <div className="flex gap-1.5 mt-2">
                    {(buyCurrency === "NGN"
                      ? [10000, 25000, 50000, 100000]
                      : [10, 25, 50, 100]
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmountInput(preset)}
                        className="flex-1 py-1 rounded-lg bg-white/[0.04] hover:bg-white/10 text-[11px] font-mono text-zinc-300 cursor-pointer"
                      >
                        {buyCurrency === "NGN"
                          ? `₦${preset / 1000}k`
                          : `$${preset}`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-black/40 border border-white/[0.06] p-3 space-y-1.5 text-xs font-mono">
                  <div className="flex justify-between">
                    <span className="text-zinc-400">USDC Value</span>
                    <span className="text-emerald-300">
                      ≈ {formatUsd(effectiveUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Est. Receive</span>
                    <span className="text-white font-bold">
                      {detail?.token?.price
                        ? `${(effectiveUsd / detail.token.price).toFixed(4)} ${detail.token.symbol}`
                        : "—"}
                    </span>
                  </div>
                  {quote?.route && (
                    <div className="flex justify-between text-[11px]">
                      <span className="text-zinc-500">Route</span>
                      <span className="text-zinc-300">
                        {buyCurrency === "NGN" ? "PAJ NGN → " : ""}
                        {quote.route.join(" → ")}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  disabled={busy}
                  onClick={handleExecuteTrade}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-extrabold text-sm cursor-pointer"
                >
                  {busy
                    ? "Processing..."
                    : buyCurrency === "NGN"
                      ? `Buy ${detail?.token?.symbol || ""} with ${formatNgn(amountInput)}`
                      : `Swap ${formatUsd(effectiveUsd)} → ${detail?.token?.symbol || ""}`}
                </button>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Sell Value (USD equiv)
                  </label>
                  <input
                    type="number"
                    min={5}
                    value={amountInput}
                    onChange={(e) => setAmountInput(Number(e.target.value))}
                    className="w-full px-3.5 py-3 rounded-xl bg-black/50 border border-white/10 text-lg font-mono font-extrabold outline-none"
                  />
                </div>

                {/* 3 Payout Destinations */}
                <div className="space-y-2">
                  <div className="text-xs text-zinc-400">
                    Where should your profits go?
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: "card" as const, label: "Virtual Card", icon: CreditCard },
                      { id: "ngn" as const, label: "₦ Bank", icon: Building2 },
                      { id: "wallet" as const, label: "USDC Wallet", icon: Wallet },
                    ].map((d) => {
                      const Icon = d.icon;
                      return (
                        <button
                          key={d.id}
                          onClick={() => setSellDestination(d.id)}
                          className={`p-2 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer ${
                            sellDestination === d.id
                              ? "bg-emerald-500/15 border-emerald-400 text-emerald-200"
                              : "bg-black/30 border-white/10 text-zinc-400"
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {sellDestination === "card" && cards.length > 0 && (
                  <select
                    value={sweepCardId}
                    onChange={(e) => setSweepCardId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs outline-none"
                  >
                    {cards.map((c) => (
                      <option key={c.id} value={c.vibedCardId}>
                        Sweep to: {c.label}
                      </option>
                    ))}
                  </select>
                )}

                {sellDestination === "ngn" && (
                  <div className="text-xs text-amber-300 font-mono bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl">
                    Est. NIBSS NIP Payout: {formatNgn(amountInput * ngnOffRate)}
                    {savedBanks.length === 0 && (
                      <Link
                        href="/fund?tab=naira"
                        className="block underline text-amber-200 mt-1"
                      >
                        Verify your Nigerian bank on Fund → Naira first →
                      </Link>
                    )}
                  </div>
                )}

                <button
                  disabled={busy}
                  onClick={handleExecuteTrade}
                  className="w-full py-3 rounded-xl bg-red-500 hover:bg-red-400 text-white font-extrabold text-sm cursor-pointer"
                >
                  {busy
                    ? "Signing Swap..."
                    : `Sell ${detail?.token?.symbol || ""} → ${
                        sellDestination === "card"
                          ? "Virtual Card"
                          : sellDestination === "ngn"
                            ? "₦ Nigerian Bank"
                            : "Solana USDC"
                      }`}
                </button>
              </>
            )}

            {/* Pending Naira Trade Instructions */}
            {pendingNairaOrder && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3.5 space-y-2 text-xs">
                <div className="font-bold text-emerald-300">
                  Step 2: Complete ₦ Bank Transfer ({formatNgn(pendingNairaOrder.ngnAmount)})
                </div>
                {pendingNairaOrder.depositAccount && (
                  <div className="font-mono text-white">
                    {pendingNairaOrder.depositBank} ·{" "}
                    <strong>{pendingNairaOrder.depositAccount}</strong>
                  </div>
                )}
                <p className="text-[11px] text-zinc-300">
                  Once PAJ settles {formatUsd(pendingNairaOrder.usdcAmount)} USDC
                  to your Solana wallet, switch to USDC above and tap Swap in 1 click!
                </p>
                <button
                  onClick={async () => {
                    await apiFetch("/api/sandbox", {
                      method: "POST",
                      body: JSON.stringify({
                        action: "simulate_paj_complete",
                        orderId: pendingNairaOrder.id,
                      }),
                    });
                    setPendingNairaOrder((prev) =>
                      prev ? { ...prev, status: "COMPLETED" } : prev
                    );
                    setBuyCurrency("USDC");
                    setAmountInput(pendingNairaOrder.usdcAmount);
                    setNotice(
                      "Simulated PAJ Naira transfer settled as Solana USDC! Ready to execute swap."
                    );
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-semibold cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5" /> Simulate ₦ Settled (Judge Demo)
                </button>
              </div>
            )}

            {/* Post-Trade Profit Sweep Banner */}
            {lastTx && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3.5 space-y-2 text-xs">
                <div className="font-bold text-amber-200 flex items-center justify-between">
                  <span>Lock In Your Profit!</span>
                  <a
                    href={`https://solscan.io/tx/${lastTx.signature}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                  >
                    Solscan <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handlePostSellSweep("card")}
                    className="py-2 rounded-lg bg-emerald-500 text-black font-bold cursor-pointer"
                  >
                    Sweep → Virtual Card
                  </button>
                  <button
                    onClick={() => handlePostSellSweep("ngn")}
                    className="py-2 rounded-lg bg-amber-400 text-black font-bold cursor-pointer"
                  >
                    Cash Out → ₦ Bank
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Social Leaderboard / Trade-to-Spend Feed */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Live ngPAY Social Trading Feed
            </h3>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Executed Solana &amp; Naira trades and Profit-to-Virtual-Card
                sweeps appear live here.
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {leaderboard.slice(0, 8).map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between text-xs bg-black/30 rounded-xl px-3 py-2"
                  >
                    <div>
                      <span className="font-bold text-white">
                        @{r.user.ngpayHandle || shortenAddress(r.user.solanaAddress)}
                      </span>{" "}
                      <span
                        className={
                          r.side === "buy" ? "text-emerald-400" : "text-amber-300"
                        }
                      >
                        {r.side} ${r.symbol}
                      </span>
                      {r.paidWithNaira && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                          w/ ₦
                        </span>
                      )}
                      {r.sweptToCardId && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          → Card
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-zinc-300">
                      {formatUsd(r.usdAmount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
