import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";

export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const STARTER_GAS_MIN_SOL = 0.005;

export function getSolanaRpcUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ||
    "https://api.mainnet-beta.solana.com"
  );
}

export function getNgpayMint(): string {
  return (process.env.NEXT_PUBLIC_NGPAY_MINT || "").trim();
}

export interface WalletBalances {
  sol: number;
  usdc: number;
  ngpay: number;
  needsStarterGas: boolean;
  tier: "standard" | "holder" | "pro";
}

export function computeNgpayTier(ngpayBalance: number): "standard" | "holder" | "pro" {
  if (ngpayBalance >= 100_000) return "pro";
  if (ngpayBalance >= 1_000) return "holder";
  return "standard";
}

export async function getSolanaWalletBalances(
  walletAddress: string
): Promise<WalletBalances> {
  try {
    const conn = new Connection(getSolanaRpcUrl(), "confirmed");
    const owner = new PublicKey(walletAddress);

    const lamports = await conn.getBalance(owner);
    const sol = lamports / LAMPORTS_PER_SOL;

    // Fetch USDC SPL balance
    let usdc = 0;
    try {
      const usdcAccounts = await conn.getParsedTokenAccountsByOwner(owner, {
        mint: new PublicKey(SOLANA_USDC_MINT),
      });
      for (const acc of usdcAccounts.value) {
        const amt = acc.account.data.parsed?.info?.tokenAmount?.uiAmount;
        if (typeof amt === "number") usdc += amt;
      }
    } catch {
      // RPC rate limit fallback
    }

    // Fetch $NGPAY SPL balance if mint configured
    let ngpay = 0;
    const ngpayMint = getNgpayMint();
    if (ngpayMint) {
      try {
        const ngpayAccounts = await conn.getParsedTokenAccountsByOwner(owner, {
          mint: new PublicKey(ngpayMint),
        });
        for (const acc of ngpayAccounts.value) {
          const amt = acc.account.data.parsed?.info?.tokenAmount?.uiAmount;
          if (typeof amt === "number") ngpay += amt;
        }
      } catch {
        // Ignore if mint not yet live or RPC busy
      }
    }

    return {
      sol: Number(sol.toFixed(5)),
      usdc: Number(usdc.toFixed(2)),
      ngpay: Number(ngpay.toFixed(2)),
      needsStarterGas: sol < STARTER_GAS_MIN_SOL,
      tier: computeNgpayTier(ngpay),
    };
  } catch {
    return {
      sol: 0,
      usdc: 0,
      ngpay: 0,
      needsStarterGas: true,
      tier: "standard",
    };
  }
}

/**
 * Optional onboarding gas-dripper: sends a tiny 0.005 SOL float to brand-new
 * Naira users who have 0 SOL so their first Vibed Terminal trade succeeds
 * without hitting "insufficient SOL for fee".
 */
export async function maybeDripStarterGas(
  recipientAddress: string
): Promise<{ dripped: boolean; signature?: string; reason?: string }> {
  const payerSecret = (process.env.SOLANA_GAS_PAYER_SECRET_KEY || "").trim();
  if (!payerSecret) {
    return { dripped: false, reason: "GAS_PAYER_NOT_CONFIGURED" };
  }

  try {
    const conn = new Connection(getSolanaRpcUrl(), "confirmed");
    const recipient = new PublicKey(recipientAddress);
    const currentLamports = await conn.getBalance(recipient);
    if (currentLamports >= STARTER_GAS_MIN_SOL * LAMPORTS_PER_SOL) {
      return { dripped: false, reason: "ALREADY_FUNDED" };
    }

    const secretBytes = payerSecret.startsWith("[")
      ? Uint8Array.from(JSON.parse(payerSecret))
      : bs58.decode(payerSecret);
    const payer = Keypair.fromSecretKey(secretBytes);

    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: recipient,
        lamports: Math.round(STARTER_GAS_MIN_SOL * LAMPORTS_PER_SOL),
      })
    );

    const signature = await sendAndConfirmTransaction(conn, tx, [payer]);
    return { dripped: true, signature };
  } catch (err) {
    return {
      dripped: false,
      reason: err instanceof Error ? err.message : "GAS_DRIP_FAILED",
    };
  }
}

export function buildSolanaPayUsdcUrl(params: {
  recipient: string;
  amountUsdc: number;
  label?: string;
  message?: string;
}): string {
  const url = new URL(`solana:${params.recipient}`);
  url.searchParams.set("amount", params.amountUsdc.toFixed(2));
  url.searchParams.set("spl-token", SOLANA_USDC_MINT);
  if (params.label) url.searchParams.set("label", params.label);
  if (params.message) url.searchParams.set("message", params.message);
  return url.toString();
}
