import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { STELLAR_CONFIG } from "./stellar-config";

export interface Sep24AnchorInfo {
  domain: string;
  webAuthEndpoint: string | null;
  transferServerSep24: string | null;
  signingKey: string | null;
  depositAssets: Record<
    string,
    {
      enabled?: boolean;
      min_amount?: number;
      max_amount?: number;
      fee_fixed?: number;
      fee_percent?: number;
    }
  >;
  withdrawAssets: Record<
    string,
    {
      enabled?: boolean;
      min_amount?: number;
      max_amount?: number;
      fee_fixed?: number;
      fee_percent?: number;
    }
  >;
  live: boolean;
}

function parseTomlValue(toml: string, key: string): string | null {
  const re = new RegExp(`^\\s*${key}\\s*=\\s*"([^"]+)"`, "m");
  const match = toml.match(re);
  return match ? match[1].trim() : null;
}

/**
 * Discovers a Stellar Anchor's SEP-1 stellar.toml & SEP-24 /info metadata live.
 * Works out-of-the-box with `testanchor.stellar.org` on Testnet and
 * Yellow Card / LinkIO (`NGNC`) / MoneyGram on Mainnet.
 */
export async function discoverSep24Anchor(
  domain = STELLAR_CONFIG.sep24AnchorDomain
): Promise<Sep24AnchorInfo> {
  try {
    const tomlRes = await fetch(
      `https://${domain}/.well-known/stellar.toml`,
      { cache: "no-store" }
    );
    if (!tomlRes.ok) {
      throw new Error(`stellar.toml returned ${tomlRes.status}`);
    }
    const toml = await tomlRes.text();
    const webAuthEndpoint = parseTomlValue(toml, "WEB_AUTH_ENDPOINT");
    const transferServerSep24 = parseTomlValue(toml, "TRANSFER_SERVER_SEP0024");
    const signingKey = parseTomlValue(toml, "SIGNING_KEY");

    let depositAssets: Sep24AnchorInfo["depositAssets"] = {};
    let withdrawAssets: Sep24AnchorInfo["withdrawAssets"] = {};

    if (transferServerSep24) {
      const infoRes = await fetch(
        `${transferServerSep24.replace(/\/$/, "")}/info`,
        { cache: "no-store" }
      );
      if (infoRes.ok) {
        const info = (await infoRes.json()) as {
          deposit?: Sep24AnchorInfo["depositAssets"];
          withdraw?: Sep24AnchorInfo["withdrawAssets"];
        };
        depositAssets = info.deposit || {};
        withdrawAssets = info.withdraw || {};
      }
    }

    return {
      domain,
      webAuthEndpoint,
      transferServerSep24,
      signingKey,
      depositAssets,
      withdrawAssets,
      live: true,
    };
  } catch {
    return {
      domain,
      webAuthEndpoint: null,
      transferServerSep24: null,
      signingKey: null,
      depositAssets: {},
      withdrawAssets: {},
      live: false,
    };
  }
}

/**
 * Step 1 of SEP-10 Web Authentication: fetch challenge XDR from the anchor.
 */
export async function fetchSep10Challenge(params: {
  domain?: string;
  account: string;
}): Promise<{
  domain: string;
  webAuthEndpoint: string;
  transferServerSep24: string;
  transactionXdr: string;
  networkPassphrase: string;
}> {
  const domain = params.domain || STELLAR_CONFIG.sep24AnchorDomain;
  const info = await discoverSep24Anchor(domain);
  if (!info.live || !info.webAuthEndpoint || !info.transferServerSep24) {
    throw new Error(`Anchor ${domain} does not advertise SEP-10 + SEP-24 endpoints`);
  }

  const url = new URL(info.webAuthEndpoint);
  url.searchParams.set("account", params.account);

  const res = await fetch(url.toString(), { cache: "no-store" });
  const data = (await res.json()) as {
    transaction?: string;
    network_passphrase?: string;
    error?: string;
  };
  if (!res.ok || !data.transaction) {
    throw new Error(data.error || `SEP-10 challenge failed (${res.status})`);
  }

  return {
    domain,
    webAuthEndpoint: info.webAuthEndpoint,
    transferServerSep24: info.transferServerSep24,
    transactionXdr: data.transaction,
    networkPassphrase:
      data.network_passphrase || STELLAR_CONFIG.networkPassphrase,
  };
}

/**
 * Step 2 of SEP-10 + Step 3 of SEP-24: submit a client-signed SEP-10 challenge XDR
 * to obtain a real JWT, then initiate a live interactive SEP-24 deposit or withdrawal session.
 */
export async function completeSep10AndStartSep24(params: {
  domain?: string;
  signedChallengeXdr: string;
  kind: "deposit" | "withdraw";
  assetCode: string;
  account?: string;
  amount?: string;
}): Promise<{
  domain: string;
  kind: "deposit" | "withdraw";
  assetCode: string;
  transactionId: string;
  interactiveUrl: string;
  type: string;
}> {
  const domain = params.domain || STELLAR_CONFIG.sep24AnchorDomain;
  const info = await discoverSep24Anchor(domain);
  if (!info.live || !info.webAuthEndpoint || !info.transferServerSep24) {
    throw new Error(`Anchor ${domain} SEP-10/SEP-24 endpoints unavailable`);
  }

  // Exchange signed SEP-10 challenge for JWT
  const authRes = await fetch(info.webAuthEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transaction: params.signedChallengeXdr }),
  });
  const authData = (await authRes.json()) as { token?: string; error?: string };
  if (!authRes.ok || !authData.token) {
    throw new Error(authData.error || `SEP-10 token exchange failed (${authRes.status})`);
  }

  // Start live interactive SEP-24 deposit or withdrawal
  const sep24Base = info.transferServerSep24.replace(/\/$/, "");
  const payload: Record<string, string> = {
    asset_code: params.assetCode,
  };
  if (params.account) payload.account = params.account;
  if (params.amount) payload.amount = params.amount;

  const txRes = await fetch(
    `${sep24Base}/transactions/${params.kind}/interactive`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authData.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );
  const txData = (await txRes.json()) as {
    id?: string;
    url?: string;
    type?: string;
    error?: string;
  };
  if (!txRes.ok || !txData.url) {
    throw new Error(
      txData.error || `SEP-24 ${params.kind} interactive start failed (${txRes.status})`
    );
  }

  return {
    domain,
    kind: params.kind,
    assetCode: params.assetCode,
    transactionId: txData.id || "",
    interactiveUrl: txData.url,
    type: txData.type || "interactive_customer_info_needed",
  };
}

/**
 * Full 1-click SEP-10 + SEP-24 interactive session launcher using a Keypair
 * (used by Telegram Bot commands and instant Testnet Judge Mode).
 */
export async function launchSep24WithKeypair(params: {
  domain?: string;
  kind: "deposit" | "withdraw";
  assetCode: string;
  keypair?: Keypair;
  amount?: string;
}): Promise<{
  account: string;
  domain: string;
  kind: "deposit" | "withdraw";
  assetCode: string;
  transactionId: string;
  interactiveUrl: string;
  type: string;
}> {
  const kp = params.keypair || Keypair.random();
  const challenge = await fetchSep10Challenge({
    domain: params.domain,
    account: kp.publicKey(),
  });
  const tx = TransactionBuilder.fromXDR(
    challenge.transactionXdr,
    challenge.networkPassphrase
  );
  tx.sign(kp);
  const started = await completeSep10AndStartSep24({
    domain: challenge.domain,
    signedChallengeXdr: tx.toXDR(),
    kind: params.kind,
    assetCode: params.assetCode,
    account: kp.publicKey(),
    amount: params.amount,
  });
  return { account: kp.publicKey(), ...started };
}
