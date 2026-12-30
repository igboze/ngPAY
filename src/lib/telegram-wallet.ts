import { createHmac } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { fundTestnetAccount, getAccountBalances } from "./soroban-client";
import { STELLAR_CONFIG } from "./stellar-config";

const DERIVATION_DOMAIN = "ngPAY-ORBIT-TG-TESTNET-WALLET-v1";

/**
 * BOT DEMO SIGNER — custodial, Stellar Testnet ONLY (docs/threat-model.md).
 *
 * The bot derives each Telegram user's keypair server-side from a Worker
 * secret + user id, so the SERVER can sign for every bot wallet. That is
 * acceptable only because these are Friendbot-funded Testnet demo accounts
 * with no real funds. It must never be pointed at mainnet: derivation
 * refuses non-Testnet config, and refuses to run without a real master
 * secret outside local development (a public fallback seed would let
 * anyone derive every bot wallet).
 */
export const TELEGRAM_DEMO_SIGNER_LABEL =
  "server-held Testnet demo signer (custodial demo only — never send real/mainnet funds)";

function masterSecretOrThrow(): string {
  const secret =
    process.env.TELEGRAM_WALLET_MASTER_SECRET ||
    process.env.TELEGRAM_WEBHOOK_SECRET ||
    process.env.TELEGRAM_BOT_TOKEN;
  if (secret) return secret;
  const localDev =
    process.env.NODE_ENV === "development" ||
    process.env.TELEGRAM_WALLET_ALLOW_INSECURE_LOCAL_SEED === "true";
  if (localDev) return "ngpay-orbit-local-testnet-sim-seed";
  throw new Error(
    "Telegram demo signer is not configured: set TELEGRAM_WALLET_MASTER_SECRET (Worker secret). Refusing to derive bot wallets from a public fallback seed."
  );
}

/**
 * Derives a deterministic, persistent Stellar Testnet Keypair for a Telegram user
 * without requiring an external database — works identically across stateless
 * Cloudflare Workers edge isolates.
 *
 * Security note: Strictly for Stellar Testnet demo accounts; entropy is keyed
 * with the runtime Worker secret (never committed to source control). The
 * server holds signing power — see TELEGRAM_DEMO_SIGNER_LABEL.
 */
export function deriveTelegramUserKeypair(userId: string | number): Keypair {
  if (!STELLAR_CONFIG.isTestnet) {
    throw new Error(
      "Telegram demo signer is Stellar Testnet-only and refuses mainnet configuration. Mainnet bot payments require user-held keys (Mini App wallet signing)."
    );
  }
  const seed = createHmac("sha256", masterSecretOrThrow())
    .update(`${DERIVATION_DOMAIN}:${String(userId)}`)
    .digest();

  return Keypair.fromRawEd25519Seed(seed);
}

/**
 * Ensures the Telegram user has an active, funded Stellar Testnet demo wallet
 * (server-held demo signer — see above). On first `/start`, automatically
 * funds their wallet via Stellar Friendbot.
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
