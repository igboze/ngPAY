import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  FALLBACK_PREVIEW_TOKENS,
  buildTerminalTrade,
  getTerminalCandles,
  getTerminalConfig,
  getTerminalHolders,
  getTerminalToken,
  getTerminalTokens,
  getTerminalTrades,
  isTerminalConfigured,
  quoteTerminalTrade,
  searchTerminalTokens,
  submitTerminalTrade,
  TerminalToken,
} from "@/lib/terminal";
import { getNgpayMint } from "@/lib/solana";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const action = req.nextUrl.searchParams.get("action") || "tokens";
  const configured = isTerminalConfigured();

  try {
    if (action === "config") {
      if (!configured) {
        return NextResponse.json({
          configured: false,
          config: {
            name: "ngPAY Terminal",
            accent_color: "#10B981",
            fee_percent: 1.0,
            show_powered_by: true,
          },
        });
      }
      const config = await getTerminalConfig();
      return NextResponse.json({ configured: true, config });
    }

    if (action === "tokens") {
      const ngpayMint = getNgpayMint();
      let tokens: TerminalToken[] = [];

      if (configured) {
        const res = await getTerminalTokens();
        tokens = res.tokens || [];
        if (ngpayMint) {
          const exists = tokens.find((t) => t.mint === ngpayMint);
          if (exists) {
            exists.isPinnedNgpay = true;
          } else {
            try {
              const ngTok = await getTerminalToken(ngpayMint);
              tokens.unshift({ ...ngTok, isPinnedNgpay: true });
            } catch {
              // Mint not indexed yet
            }
          }
        }
      } else {
        tokens = [...FALLBACK_PREVIEW_TOKENS];
      }

      // Always include a pinned $NGPAY banner token card if launchpad mint isn't set yet
      if (!ngpayMint) {
        tokens.unshift({
          mint: "NGPAY_LAUNCHPAD_SOON",
          symbol: "NGPAY",
          name: "ngPAY Launchpad Token",
          decimals: 6,
          price: 0.005,
          change24h: 0,
          mcap: 5000,
          liquidity: 5000,
          volume24h: 0,
          holders: 1,
          stock: false,
          isPinnedNgpay: true,
          spark: [0.0048, 0.0049, 0.005, 0.005, 0.005],
        });
      }

      return NextResponse.json({ configured, tokens, ngpayMint: ngpayMint || null });
    }

    if (action === "search") {
      const q = req.nextUrl.searchParams.get("q")?.trim() || "";
      if (q.length < 2) return NextResponse.json({ tokens: [] });
      if (!configured) {
        const lower = q.toLowerCase();
        return NextResponse.json({
          configured: false,
          tokens: FALLBACK_PREVIEW_TOKENS.filter(
            (t) =>
              t.symbol.toLowerCase().includes(lower) ||
              t.name.toLowerCase().includes(lower) ||
              t.mint.toLowerCase().includes(lower)
          ),
        });
      }
      const res = await searchTerminalTokens(q);
      return NextResponse.json({ configured: true, tokens: res.tokens || [] });
    }

    if (action === "detail") {
      const mint = req.nextUrl.searchParams.get("mint")?.trim() || "";
      const tf = (req.nextUrl.searchParams.get("tf") || "15m") as
        | "1m"
        | "5m"
        | "15m"
        | "1h"
        | "4h"
        | "1D";

      if (!configured || mint === "NGPAY_LAUNCHPAD_SOON") {
        const base =
          FALLBACK_PREVIEW_TOKENS.find((t) => t.mint === mint) ||
          FALLBACK_PREVIEW_TOKENS[0];
        const now = Math.floor(Date.now() / 1000);
        const step = tf === "1D" ? 86400 : tf === "1h" ? 3600 : 900;
        let p = base.price * 0.94;
        const candles = Array.from({ length: 48 }, (_, i) => {
          const o = p;
          const delta = (Math.sin(i * 0.45) * 0.008 + 0.0014) * base.price;
          const c = Math.max(0.000001, o + delta);
          const h = Math.max(o, c) * 1.004;
          const l = Math.min(o, c) * 0.996;
          p = c;
          return { t: now - (48 - i) * step, o, h, l, c, v: Math.round(12000 + i * 420) };
        });
        return NextResponse.json({
          configured: false,
          token: base,
          candles,
          trades: [
            {
              id: "tr_1",
              side: "buy",
              usd: 120.5,
              amount: Number((120.5 / base.price).toFixed(4)),
              price: base.price,
              wallet: "9WzD…AWWM",
              tx: "demo",
              at: new Date().toISOString(),
            },
          ],
          holders: [{ wallet: "9WzD…AWWM", amount: 250000, pct: 2.5 }],
        });
      }

      const [token, candlesRes, tradesRes, holdersRes] = await Promise.all([
        getTerminalToken(mint),
        getTerminalCandles(mint, tf).catch(() => ({ candles: [] })),
        getTerminalTrades(mint).catch(() => ({ trades: [] })),
        getTerminalHolders(mint).catch(() => ({ holders: [] })),
      ]);

      return NextResponse.json({
        configured: true,
        token,
        candles: candlesRes.candles || [],
        trades: tradesRes.trades || [],
        holders: holdersRes.holders || [],
      });
    }

    if (action === "leaderboard") {
      const receipts = await prisma.tradeReceipt.findMany({
        orderBy: { createdAt: "desc" },
        take: 30,
        include: {
          user: {
            select: { ngpayHandle: true, solanaAddress: true, ngpayTier: true },
          },
        },
      });
      return NextResponse.json({ receipts });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "TERMINAL_ERROR",
          message: err instanceof Error ? err.message : "Terminal request failed",
        },
      },
      { status: 502 }
    );
  }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("quote"),
    wallet: z.string().min(32),
    mint: z.string().min(32),
    side: z.enum(["buy", "sell"]),
    usd: z.number().min(1).max(10000).optional(),
    amount: z.string().optional(),
  }),
  z.object({
    action: z.literal("build"),
    wallet: z.string().min(32),
    mint: z.string().min(32),
    side: z.enum(["buy", "sell"]),
    usd: z.number().min(1).max(10000).optional(),
    amount: z.string().optional(),
  }),
  z.object({
    action: z.literal("submit"),
    wallet: z.string().min(32),
    mint: z.string().min(32),
    signed_transaction: z.string().min(20),
    fingerprint: z.string().min(2),
    symbol: z.string().default("TOKEN"),
    tokenName: z.string().optional(),
    side: z.enum(["buy", "sell"]).default("buy"),
    usdAmount: z.number().default(0),
    ngnEquivalent: z.number().optional(),
    paidWithNaira: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("record_receipt"),
    mint: z.string(),
    symbol: z.string(),
    tokenName: z.string().optional(),
    side: z.enum(["buy", "sell"]),
    usdAmount: z.number(),
    ngnEquivalent: z.number().optional(),
    txSignature: z.string(),
    paidWithNaira: z.boolean().default(false),
    sweptToCardId: z.string().optional(),
    cashedOutToNgn: z.boolean().default(false),
    pnlPercent: z.number().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = postSchema.parse(await req.json());

    if (body.action === "quote") {
      if (!isTerminalConfigured()) {
        const usd = body.usd || 25;
        return NextResponse.json({
          configured: false,
          quote: {
            amountIn: String(Math.round(usd * 1_000_000)),
            amountOut: String(Math.round(usd * 500_000)),
            minAmountOut: String(Math.round(usd * 495_000)),
            feeOut: String(Math.round(usd * 10_000)),
            partnerFee: String(Math.round(usd * 8_000)),
            route: ["Vibed Terminal Preview"],
          },
        });
      }
      const res = await quoteTerminalTrade({
        wallet: body.wallet,
        mint: body.mint,
        side: body.side,
        usd: body.usd,
        amount: body.amount,
      });
      return NextResponse.json({ configured: true, ...res });
    }

    if (body.action === "build") {
      const res = await buildTerminalTrade({
        wallet: body.wallet,
        mint: body.mint,
        side: body.side,
        usd: body.usd,
        amount: body.amount,
      });
      return NextResponse.json(res);
    }

    if (body.action === "submit") {
      const res = await submitTerminalTrade({
        wallet: body.wallet,
        mint: body.mint,
        signed_transaction: body.signed_transaction,
        fingerprint: body.fingerprint,
      });

      const user = await getAuthenticatedUser(req);
      if (user && res.signature) {
        await prisma.tradeReceipt
          .upsert({
            where: { txSignature: res.signature },
            update: {},
            create: {
              userId: user.id,
              mint: body.mint,
              symbol: body.symbol,
              tokenName: body.tokenName,
              side: body.side,
              usdAmount: body.usdAmount,
              ngnEquivalent: body.ngnEquivalent,
              txSignature: res.signature,
              paidWithNaira: body.paidWithNaira,
            },
          })
          .catch(() => {});
      }

      return NextResponse.json(res);
    }

    if (body.action === "record_receipt") {
      const user = await getAuthenticatedUser(req);
      if (!user) {
        return NextResponse.json(
          { error: { code: "UNAUTHORIZED", message: "Sign in required." } },
          { status: 401 }
        );
      }
      const receipt = await prisma.tradeReceipt.upsert({
        where: { txSignature: body.txSignature },
        update: {
          sweptToCardId: body.sweptToCardId,
          cashedOutToNgn: body.cashedOutToNgn,
        },
        create: {
          userId: user.id,
          mint: body.mint,
          symbol: body.symbol,
          tokenName: body.tokenName,
          side: body.side,
          usdAmount: body.usdAmount,
          ngnEquivalent: body.ngnEquivalent,
          txSignature: body.txSignature,
          paidWithNaira: body.paidWithNaira,
          sweptToCardId: body.sweptToCardId,
          cashedOutToNgn: body.cashedOutToNgn,
          pnlPercent: body.pnlPercent,
        },
      });
      return NextResponse.json({ receipt });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "TERMINAL_POST_FAILED",
          message: err instanceof Error ? err.message : "Trade action failed",
        },
      },
      { status: 400 }
    );
  }
}
