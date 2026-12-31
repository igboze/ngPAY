import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { fundTestnetAccount, getAccountBalances } from "./soroban-client";
import { STELLAR_CONFIG } from "./stellar-config";

const DERIVATION_DOMAIN = "ngPAY-ORBIT-TG-TESTNET-WALLET-v1";
/** Simulator wallets live in a fully separate derivation domain: a
 * simulator identity can never derive a real Telegram user's wallet,
 * even if the raw id strings were ever to collide. */
const SIM_DERIVATION_DOMAIN = "ngPAY-ORBIT-SIM-TESTNET-WALLET-v1";
const SIM_TOKEN_DOMAIN = "ngPAY-ORBIT-SIM-SESSION-v1";
export const SIMULATOR_USER_PREFIX = "sim:";
/** Practice sessions last 30 days; after that the simulator simply
 * starts a fresh practice wallet (play money only). */
export const SIMULATOR_TOKEN_TTL_SECONDS = 30 * 24 * 3600;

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

export function isSimulatorUserId(userId: string | number): boolean {
  return String(userId).startsWith(SIMULATOR_USER_PREFIX);
}

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function simTokenSignature(randomPart: string, expiresAt: number): string {
  return b64url(
    createHmac("sha256", masterSecretOrThrow())
      .update(`${SIM_TOKEN_DOMAIN}:${randomPart}.${expiresAt}`)
      .digest()
  );
}

/**
 * Issues a server-bound simulator session. The identity is 256 bits of
 * server randomness inside an HMAC-signed, expiring token (signed with
 * the existing server secret — no new secret to configure). The client
 * only ever holds this opaque token; it can never choose, guess, or
 * replay-as a Telegram user id. Fails closed (throws) when no server
 * secret is configured outside local development.
 */
export function issueSimulatorSession(nowMs = Date.now()): {
  userId: string;
  simToken: string;
} {
  const randomPart = b64url(randomBytes(32));
  const expiresAt = Math.floor(nowMs / 1000) + SIMULATOR_TOKEN_TTL_SECONDS;
  const simToken = `sim-v1.${randomPart}.${expiresAt}.${simTokenSignature(
    randomPart,
    expiresAt
  )}`;
  return { userId: `${SIMULATOR_USER_PREFIX}${randomPart}`, simToken };
}

/** Returns the simulator userId for a valid, unexpired token, else null. */
export function verifySimulatorToken(
  token: unknown,
  nowMs = Date.now()
): string | null {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "sim-v1") return null;
  const [, randomPart, expRaw, sig] = parts;
  if (!/^[A-Za-z0-9_-]{43}$/.test(randomPart)) return null;
  const expiresAt = Number(expRaw);
  if (!Number.isInteger(expiresAt) || expiresAt * 1000 <= nowMs) return null;
  let expected: string;
  try {
    expected = simTokenSignature(randomPart, expiresAt);
  } catch {
    return null; // no server secret configured: fail closed
  }
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return `${SIMULATOR_USER_PREFIX}${randomPart}`;
}

/**
 * Resolves a simulator request to an identity. Any client-supplied
 * `sessionId` is IGNORED — it was previously used verbatim as the user
 * id, which let anyone impersonate any Telegram user (same wallet
 * domain) by sending their numeric id. A missing/invalid/expired token
 * gets a brand-new server-issued practice session, never the identity
 * the client asked for.
 */
export function resolveSimulatorSession(input: {
  simToken?: unknown;
  sessionId?: unknown; // legacy client-chosen id: never trusted
}): { userId: string; simToken: string; issued: boolean } {
  void input.sessionId;
  const existing = verifySimulatorToken(input.simToken);
  if (existing && typeof input.simToken === "string") {
    return { userId: existing, simToken: input.simToken, issued: false };
  }
  const fresh = issueSimulatorSession();
  return { ...fresh, issued: true };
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
  const id = String(userId);
  const domain = isSimulatorUserId(id)
    ? SIM_DERIVATION_DOMAIN
    : DERIVATION_DOMAIN;
  const seed = createHmac("sha256", masterSecretOrThrow())
    .update(`${domain}:${id}`)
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
