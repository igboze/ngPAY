const resolvedNetwork = (
  process.env.NEXT_PUBLIC_STELLAR_NETWORK || "testnet"
).toLowerCase() === "mainnet"
  ? "mainnet"
  : "testnet";

export const STELLAR_CONFIG = {
  network: resolvedNetwork as "testnet" | "mainnet",
  isTestnet: resolvedNetwork === "testnet",
  estimatedFeeXlm: 0.0001,
  officialTelegramHandle:
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_HANDLE || "ngeepaybot",
  rpcUrl:
    process.env.NEXT_PUBLIC_STELLAR_RPC_URL ||
    "https://soroban-testnet.stellar.org",
  horizonUrl:
    process.env.NEXT_PUBLIC_STELLAR_HORIZON_URL ||
    "https://horizon-testnet.stellar.org",
  networkPassphrase:
    process.env.NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE ||
    "Test SDF Network ; September 2015",
  friendbotUrl: "https://friendbot.stellar.org",

  // ngPAY Protocol 30 ("Bell") Soroban v30 Contracts (LIVE on Stellar Testnet)
  contracts: {
    router: (
      process.env.NEXT_PUBLIC_NGPAY_ROUTER_CONTRACT_ID ||
      "CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP"
    ).trim(),
    oracleGuard: (
      process.env.NEXT_PUBLIC_NGPAY_ORACLE_GUARD_CONTRACT_ID ||
      "CDH2IWVLON6OZAW65LNVR7LJDHBDAJMNUIJU6WATPAFDTCOPGZDAX5LS"
    ).trim(),
    policyVault: (
      process.env.NEXT_PUBLIC_NGPAY_POLICY_VAULT_CONTRACT_ID ||
      "CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7"
    ).trim(),
  },

  // Stellar Asset Contracts (Testnet)
  assets: {
    xlmSac:
      process.env.NEXT_PUBLIC_XLM_SAC_ID ||
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    usdcIssuer:
      process.env.NEXT_PUBLIC_USDC_ISSUER ||
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    usdcSac:
      process.env.NEXT_PUBLIC_USDC_SAC_ID ||
      "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  },

  // Live Stellar Testnet Reflector SEP-40 Oracles
  oracles: {
    reflectorFx:
      process.env.NEXT_PUBLIC_REFLECTOR_FX_ORACLE ||
      "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
    reflectorCex:
      process.env.NEXT_PUBLIC_REFLECTOR_CEX_ORACLE ||
      "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
    reflectorSdex:
      process.env.NEXT_PUBLIC_REFLECTOR_SDEX_ORACLE ||
      "CAVLP5DH2GJPZMVO7IJY4CVOD5MWEFTJFVPD2YY2FQXOQHRGHK4D6HLP",
  },

  // Circle CCTP v2 Stellar Testnet (Domain 27)
  cctp: {
    stellarDomain: 27,
    tokenMessengerMinter:
      process.env.NEXT_PUBLIC_CCTP_TOKEN_MESSENGER ||
      "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
    messageTransmitter:
      process.env.NEXT_PUBLIC_CCTP_MESSAGE_TRANSMITTER ||
      "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
    cctpForwarder:
      process.env.NEXT_PUBLIC_CCTP_FORWARDER ||
      "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  },

  // SEP-24 Interactive Anchor
  // Seeded Testnet demo links on the sweep router (public, demo custody):
  // 1001 = XLM SAC link for /judge deposit_muxed demo + checkout sample.
  // 1002 = USDC SAC link for x402: facilitator settles USDC, so the link
  // asset and all three destination trustlines must be USDC for
  // sweep_settlement to execute (proven 2026-12-30, sweep tx
  // 22674c12586bc3540cafdbcf8e41af3341fcc536dedffcb2222244f3e45a9302).
  seededLinks: {
    xlmJudgeLinkId: process.env.NEXT_PUBLIC_SEEDED_XLM_LINK_ID || "1001",
    usdcX402LinkId: process.env.NEXT_PUBLIC_SEEDED_USDC_LINK_ID || "1002",
  },

  sep24AnchorDomain:
    process.env.NEXT_PUBLIC_SEP24_ANCHOR_DOMAIN || "testanchor.stellar.org",
} as const;

/**
 * Validates a standard Stellar public wallet address (`G...`, 56 Base32 chars).
 * Returns a human-readable validation message if invalid, or null when valid.
 */
export function validateStellarAddress(
  raw: string,
  label = "Stellar wallet address"
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return `Enter a ${label} (starts with G, 56 characters).`;
  }
  if (!trimmed.startsWith("G")) {
    return `${label} must start with the letter G (e.g. GABC…WXYZ).`;
  }
  if (trimmed.length !== 56) {
    return `${label} must be 56 characters long (currently ${trimmed.length}).`;
  }
  if (!/^G[A-Z2-7]{55}$/.test(trimmed)) {
    return `${label} contains invalid characters — Stellar addresses only use A–Z and 2–7.`;
  }
  return null;
}

export function stellarExpertTxUrl(hash: string): string {
  const net = STELLAR_CONFIG.network === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/tx/${hash}`;
}

export function stellarExpertContractUrl(contractId: string): string {
  const net = STELLAR_CONFIG.network === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/contract/${contractId}`;
}

export function stellarExpertAccountUrl(accountId: string): string {
  const net = STELLAR_CONFIG.network === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${net}/account/${accountId}`;
}
