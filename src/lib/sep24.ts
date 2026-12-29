import { STELLAR_CONFIG } from "./stellar-config";

export interface Sep24AnchorInfo {
  domain: string;
  webAuthEndpoint: string | null;
  transferServerSep24: string | null;
  signingKey: string | null;
  depositAssets: Record<string, { enabled?: boolean; min_amount?: number; max_amount?: number; fee_fixed?: number; fee_percent?: number }>;
  withdrawAssets: Record<string, { enabled?: boolean; min_amount?: number; max_amount?: number; fee_fixed?: number; fee_percent?: number }>;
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
