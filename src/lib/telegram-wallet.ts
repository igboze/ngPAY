import { createHmac } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { fundTestnetAccount, getAccountBalances } from "./soroban-client";

const DERIVATION_DOMAIN = "ngPAY-ORBIT-TG-TESTNET-WALLET-v1";

/**
 * Derives a deterministic, persistent Stellar Testnet Keypair for a Telegram user
 * without requiring an external database — works identically across stateless
 * Cloudflare Workers edge isolates.
 *
 * Security note: Strictly for Stellar Testnet accounts; entropy is keyed with the
 * runtime Worker secret (never committed to source control).
 */
export function deriveTelegramUserKeypair(userId: string | number): Keypair {
  const masterSecret =
    process.env.TELEGRAM_WALLET_MASTER_SECRET ||
    process.env.TELEGRAM_WEBHOOK_SECRET ||
    process.env.TELEGRAM_BOT_TOKEN ||
    "ngpay-orbit-local-testnet-sim-seed";

  const seed = createHmac("sha256", masterSecret)
    .update(`${DERIVATION_DOMAIN}:${String(userId)}`)
    .digest();

  return Keypair.fromRawEd25519Seed(seed);
}

/**
 * Ensures the Telegram user has an active, funded Stellar Testnet wallet.
 * On first `/start`, automatically funds their wallet via Stellar Friendbot.
 */
export async function getOrProvisionTelegramWallet(userId: string | number): Promise<{
  keypair: Keypair;
  publicKey: string;
  xlm: number;
  usdc: number;
  funded: boolean;
  newlyCreated: boolean;
}> {
  const keypair = deriveTelegramUserKeypair(userId);
  const publicKey = keypair.publicKey();

  const existing = await getAccountBalances(publicKey);
  if (existing.funded) {
    return {
      keypair,
      publicKey,
      xlm: existing.xlm,
      usdc: existing.usdc,
      funded: true,
      newlyCreated: false,
    };
  }

  // First-time user: automatically activate & fund with 10,000 Testnet XLM via Friendbot
  const ok = await fundTestnetAccount(publicKey);
  const after = ok
    ? await getAccountBalances(publicKey)
    : { funded: false, xlm: 0, usdc: 0, balances: [] };

  return {
    keypair,
    publicKey,
    xlm: after.xlm,
    usdc: after.usdc,
    funded: after.funded || ok,
    newlyCreated: true,
  };
}
