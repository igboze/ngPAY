import { NextRequest } from "next/server";
import { PrivyClient } from "@privy-io/server-auth";
import { prisma } from "./db";
import { generateShortCode } from "./crypto";

let privyClient: PrivyClient | null = null;

function getPrivyClient(): PrivyClient | null {
  const appId = (process.env.NEXT_PUBLIC_PRIVY_APP_ID || "").trim();
  const appSecret = (process.env.PRIVY_APP_SECRET || "").trim();
  if (!appId || !appSecret) return null;
  if (!privyClient) {
    privyClient = new PrivyClient(appId, appSecret);
  }
  return privyClient;
}

export function isPrivyConfigured(): boolean {
  return Boolean(
    (process.env.NEXT_PUBLIC_PRIVY_APP_ID || "").trim() &&
      (process.env.PRIVY_APP_SECRET || "").trim()
  );
}

export interface AuthenticatedUser {
  id: string;
  privyId: string;
  email: string | null;
  phone: string | null;
  solanaAddress: string | null;
  ngpayHandle: string | null;
  telegramId: string | null;
  telegramUsername: string | null;
  telegramLinkCode: string | null;
  referralSource: string | null;
  pajIdentifier: string | null;
  hasPajSession: boolean;
  ngpayTier: string;
}

function toSafeUser(user: {
  id: string;
  privyId: string;
  email: string | null;
  phone: string | null;
  solanaAddress: string | null;
  ngpayHandle: string | null;
  telegramId: string | null;
  telegramUsername: string | null;
  telegramLinkCode: string | null;
  referralSource: string | null;
  pajIdentifier: string | null;
  pajSessionToken: string | null;
  ngpayTier: string;
}): AuthenticatedUser {
  return {
    id: user.id,
    privyId: user.privyId,
    email: user.email,
    phone: user.phone,
    solanaAddress: user.solanaAddress,
    ngpayHandle: user.ngpayHandle,
    telegramId: user.telegramId,
    telegramUsername: user.telegramUsername,
    telegramLinkCode: user.telegramLinkCode,
    referralSource: user.referralSource,
    pajIdentifier: user.pajIdentifier,
    hasPajSession: Boolean(user.pajSessionToken),
    ngpayTier: user.ngpayTier,
  };
}

/**
 * Resolves and upserts the authenticated user from a Privy JWT.
 * If Privy credentials are not configured yet (local dev preview before pasting keys),
 * falls back to a deterministic local sandbox user so flows can be tested immediately.
 */
export async function getAuthenticatedUser(
  req: NextRequest
): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : req.cookies.get("privy-token")?.value?.trim() || null;

  const client = getPrivyClient();

  if (client) {
    if (!bearerToken) return null;
    try {
      const claims = await client.verifyAuthToken(bearerToken);
      const privyId = claims.userId;

      let existing = await prisma.user.findUnique({ where: { privyId } });

      // Sync email & Solana address from Privy profile if missing
      const headerSol = req.headers.get("x-solana-address")?.trim() || undefined;
      const headerRef = req.headers.get("x-referral-source")?.trim() || undefined;

      if (!existing) {
        let email: string | undefined;
        let solanaAddress: string | undefined = headerSol;
        try {
          const privyUser = await client.getUser(privyId);
          email = privyUser.email?.address;
          if (!solanaAddress) {
            const solWallet = privyUser.linkedAccounts.find(
              (a) => a.type === "wallet" && "chainType" in a && a.chainType === "solana"
            );
            if (solWallet && "address" in solWallet) {
              solanaAddress = solWallet.address;
            }
          }
        } catch {
          // Proceed with verified claims even if profile enrichment fails
        }

        existing = await prisma.user.create({
          data: {
            privyId,
            email,
            solanaAddress,
            referralSource: headerRef || "direct",
            telegramLinkCode: generateShortCode(10),
          },
        });
      } else if (
        (headerSol && existing.solanaAddress !== headerSol) ||
        !existing.telegramLinkCode
      ) {
        existing = await prisma.user.update({
          where: { id: existing.id },
          data: {
            ...(headerSol ? { solanaAddress: headerSol } : {}),
            ...(!existing.telegramLinkCode
              ? { telegramLinkCode: generateShortCode(10) }
              : {}),
          },
        });
      }

      return toSafeUser(existing);
    } catch {
      return null;
    }
  }

  // Local unconfigured-Privy sandbox preview fallback (never active once PRIVY_APP_SECRET is set)
  const devId =
    req.headers.get("x-ngpay-dev-user")?.trim() || "did:privy:ngpay_local_demo";
  const headerSol = req.headers.get("x-solana-address")?.trim() || undefined;
  const headerRef = req.headers.get("x-referral-source")?.trim() || "multichain_bot";

  let user = await prisma.user.findUnique({ where: { privyId: devId } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        privyId: devId,
        email: "builder@ngpay.app",
        solanaAddress:
          headerSol || "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
        ngpayHandle: "ngpay_demo",
        referralSource: headerRef,
        telegramLinkCode: generateShortCode(10),
      },
    });
  } else if (headerSol && user.solanaAddress !== headerSol) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { solanaAddress: headerSol },
    });
  }

  return toSafeUser(user);
}
