import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import QRCode from "qrcode";
import {
  addressScVal,
  bytesScVal,
  fetchRecentContractEvents,
  fundTestnetAccount,
  getAccountBalances,
  getRpcServer,
  i128ScVal,
  invokeContractWithKeypair,
  linkModeScVal,
  readReflectorPrice,
  simulateRead,
  u32ScVal,
  u64ScVal,
} from "./soroban-client";
import {
  buildSep0007PayUri,
  decodeMuxedContractAddress,
  encodeMuxedContractAddress,
  muxedContractToScVal,
} from "./muxed";
import {
  generatePqGuardianKeypair,
  PQ_FREEZE_CONTEXT,
  signPqEmergencyFreeze,
} from "./pq";
import { discoverSep24Anchor, launchSep24WithKeypair } from "./sep24";
import {
  getStellarCrossChainTokens,
  quoteAnyChainToStellar,
} from "./near-intents-stellar";
import {
  createPajStellarOfframpOrder,
  createPajStellarOnrampOrder,
  getPajLiveRates,
  getPajNigerianBanks,
  getPajOrderStatus,
  getPajSnapshot,
  verifyPajWebhookSignature,
} from "./paj";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "./stellar-config";
import { toStroops } from "./format";

export function serializeBigInts<T>(obj: T): T {
  return JSON.parse(
    JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

/* ============================================================================
 * 1. HEALTH & PROTOCOL 30 TELEMETRY
 * ============================================================================ */
export async function getOrbitHealth() {
  let latestLedger: { sequence: number; protocolVersion: number } | null = null;
  try {
    const rpc = getRpcServer();
    const res = await rpc.getLatestLedger();
    latestLedger = {
      sequence: res.sequence,
      protocolVersion: Number(res.protocolVersion),
    };
  } catch {
    latestLedger = null;
  }

  return {
    status: "ok",
    service: "ngPAY Orbit (Stellar Protocol 30)",
    network: STELLAR_CONFIG.network,
    rpcUrl: STELLAR_CONFIG.rpcUrl,
    latestLedger,
    contracts: STELLAR_CONFIG.contracts,
    oracles: STELLAR_CONFIG.oracles,
    cctp: STELLAR_CONFIG.cctp,
    telegramBotConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
  };
}

/* ============================================================================
 * 2. DUAL-ORACLE FX & CRYPTO GUARD (REFLECTOR SEP-40 + ngpay_oracle_guard)
 * ============================================================================ */
export interface OracleSnapshot {
  fetchedAt: number;
  fx: {
    ngnPerUsd: number;
    eurUsd: number | null;
    gbpUsd: number | null;
    source: string;
    oracleContract: string;
    timestamp: number;
  };
  crypto: {
    xlmUsd: number | null;
    usdcUsd: number | null;
    btcUsd: number | null;
    ethUsd: number | null;
    oracleContract: string;
  };
  guardedOnChain: {
    contractId: string | null;
    xlmGuard: {
      symbol?: string;
      median_price?: string;
      primary_price?: string;
      secondary_price?: string;
      spread_bps?: number;
      decimals?: number;
      timestamp?: string;
    } | null;
    eurGuard: {
      symbol?: string;
      median_price?: string;
      primary_price?: string;
      secondary_price?: string;
      spread_bps?: number;
      decimals?: number;
      timestamp?: string;
    } | null;
  };
}

let oracleCache: OracleSnapshot | null = null;

export async function getOracleSnapshot(forceRefresh = false): Promise<OracleSnapshot & { cached: boolean }> {
  if (!forceRefresh && oracleCache && Date.now() - oracleCache.fetchedAt < 30_000) {
    return { ...oracleCache, cached: true };
  }

  const [xlm, usdc, btc, eth, ngn, eur, gbp] = await Promise.all([
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "XLM"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "USDC"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "BTC"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorCex, "ETH"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorFx, "NGN"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorFx, "EUR"),
    readReflectorPrice(STELLAR_CONFIG.oracles.reflectorFx, "GBP"),
  ]);

  let ngnPerUsd = 1565;
  let ngnSource = "reference_fallback";
  let ngnTs = Math.floor(Date.now() / 1000);
  if (ngn && ngn.price > 0) {
    ngnPerUsd =
      ngn.price < 1
        ? Number((1 / ngn.price).toFixed(2))
        : Number(ngn.price.toFixed(2));
    ngnSource = "reflector_fx_live";
    ngnTs = ngn.timestamp;
  } else {
    try {
      const fxRes = await fetch("https://open.er-api.com/v6/latest/USD", {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (fxRes.ok) {
        const fxJson = (await fxRes.json()) as {
          rates?: { NGN?: number };
          time_last_update_unix?: number;
        };
        if (fxJson.rates?.NGN && fxJson.rates.NGN > 100) {
          ngnPerUsd = Number(fxJson.rates.NGN.toFixed(2));
          ngnSource = "live_fx_spot_plus_reflector";
          ngnTs = fxJson.time_last_update_unix ?? ngnTs;
        }
      }
    } catch {
      // keep reference fallback
    }
  }

  let xlmGuard: OracleSnapshot["guardedOnChain"]["xlmGuard"] = null;
  let eurGuard: OracleSnapshot["guardedOnChain"]["eurGuard"] = null;
  if (STELLAR_CONFIG.contracts.oracleGuard) {
    const [rawXlm, rawEur] = await Promise.all([
      simulateRead<Record<string, unknown>>(
        STELLAR_CONFIG.contracts.oracleGuard,
        "get_safe_price",
        [xdr.ScVal.scvSymbol("XLM")]
      ).catch(() => null),
      simulateRead<Record<string, unknown>>(
        STELLAR_CONFIG.contracts.oracleGuard,
        "get_safe_price",
        [xdr.ScVal.scvSymbol("EUR")]
      ).catch(() => null),
    ]);
    if (rawXlm) xlmGuard = serializeBigInts(rawXlm);
    if (rawEur) eurGuard = serializeBigInts(rawEur);
  }

  const snapshot: OracleSnapshot = {
    fetchedAt: Date.now(),
    fx: {
      ngnPerUsd,
      eurUsd: eur?.price ?? null,
      gbpUsd: gbp?.price ?? null,
      source: ngnSource,
      oracleContract: STELLAR_CONFIG.oracles.reflectorFx,
      timestamp: ngnTs,
    },
    crypto: {
      xlmUsd: xlm?.price ?? null,
      usdcUsd: usdc?.price ?? 1.0,
      btcUsd: btc?.price ?? null,
      ethUsd: eth?.price ?? null,
      oracleContract: STELLAR_CONFIG.oracles.reflectorCex,
    },
    guardedOnChain: {
      contractId: STELLAR_CONFIG.contracts.oracleGuard || null,
      xlmGuard,
      eurGuard,
    },
  };

  oracleCache = snapshot;
  return { ...snapshot, cached: false };
}

/* ============================================================================
 * 3. CAP-84 W... MUXED PAYMENT ROUTER (`ngpay_router`)
 * ============================================================================ */
export async function getRouterLinkById(linkId: string | bigint) {
  const routerId = STELLAR_CONFIG.contracts.router;
  if (!routerId) throw new Error("ngpay_router contract ID not configured");

  const idBig = BigInt(linkId);
  const link = await simulateRead<Record<string, unknown>>(
    routerId,
    "get_link",
    [u64ScVal(idBig)]
  );
  const muxedAddress = encodeMuxedContractAddress(routerId, idBig);
  const sep0007Uri = buildSep0007PayUri({
    destination: muxedAddress,
    memo: `ngPAY #${idBig.toString()}`,
  });
  const qrDataUrl = await QRCode.toDataURL(sep0007Uri, {
    width: 240,
    margin: 2,
  });

  return {
    deployed: true,
    routerContractId: routerId,
    link: serializeBigInts(link),
    muxedAddress,
    sep0007Uri,
    qrDataUrl,
  };
}

export async function getRouterState(opts?: { owner?: string }) {
  const routerId = STELLAR_CONFIG.contracts.router;
  if (!routerId) {
    return {
      deployed: false,
      routerContractId: null,
      stats: { total_links: "0", total_deposits: "0", total_volume: "0" },
      links: [] as Array<Record<string, unknown>>,
      events: [] as Array<Record<string, unknown>>,
    };
  }

  const [stats, events] = await Promise.all([
    simulateRead<{
      total_links: bigint;
      total_deposits: bigint;
      total_volume: bigint;
    }>(routerId, "get_stats").catch(() => ({
      total_links: 0n,
      total_deposits: 0n,
      total_volume: 0n,
    })),
    fetchRecentContractEvents([routerId], 15),
  ]);

  const totalLinks = Number(stats.total_links || 0n);
  const links: Array<Record<string, unknown>> = [];

  if (opts?.owner && opts.owner.startsWith("G")) {
    const ids = await simulateRead<bigint[]>(routerId, "get_owner_links", [
      addressScVal(opts.owner),
    ]).catch(() => []);
    for (const id of ids.slice(-10).reverse()) {
      const rec = await simulateRead<Record<string, unknown>>(
        routerId,
        "get_link",
        [u64ScVal(id)]
      ).catch(() => null);
      if (rec) {
        links.push({
          ...serializeBigInts(rec),
          muxedAddress: encodeMuxedContractAddress(routerId, id),
        });
      }
    }
  } else if (totalLinks > 0) {
    const latestId = 1000 + totalLinks;
    const start = Math.max(1001, latestId - 9);
    for (let id = latestId; id >= start; id--) {
      const rec = await simulateRead<Record<string, unknown>>(
        routerId,
        "get_link",
        [u64ScVal(id)]
      ).catch(() => null);
      if (rec) {
        links.push({
          ...serializeBigInts(rec),
          muxedAddress: encodeMuxedContractAddress(routerId, id),
        });
      }
    }
  }

  return {
    deployed: true,
    routerContractId: routerId,
    stats: serializeBigInts(stats),
    links,
    events: serializeBigInts(events),
  };
}

export async function runRouterDemoSplit(params: {
  title: string;
  mode: "PayForMe" | "FreelancerInvoice" | "GroupPool";
  depositXlm: number;
  splitWalletBps: number;
  splitYieldBps: number;
  splitSpendBps: number;
}) {
  const routerId = STELLAR_CONFIG.contracts.router;
  if (!routerId) {
    throw new Error("ngpay_router contract ID is not configured yet.");
  }
  if (params.splitWalletBps + params.splitYieldBps + params.splitSpendBps !== 10_000) {
    throw new Error("Split basis points must sum to exactly 10,000 (100%).");
  }

  const ownerKp = Keypair.random();
  const payerKp = Keypair.random();
  const yieldKp = Keypair.random();
  const spendKp = Keypair.random();

  const funded = await Promise.all([
    fundTestnetAccount(ownerKp.publicKey()),
    fundTestnetAccount(payerKp.publicKey()),
    fundTestnetAccount(yieldKp.publicKey()),
    fundTestnetAccount(spendKp.publicKey()),
  ]);
  if (!funded[0] || !funded[1]) {
    throw new Error("Stellar Testnet Friendbot is temporarily busy — retry shortly.");
  }

  const targetStroops = toStroops(params.depositXlm * 2);
  const depositStroops = toStroops(params.depositXlm);
  const assetSac = STELLAR_CONFIG.assets.xlmSac;

  const reg = await invokeContractWithKeypair({
    keypair: ownerKp,
    contractId: routerId,
    method: "register_link",
    args: [
      addressScVal(ownerKp.publicKey()),
      linkModeScVal(params.mode),
      nativeToScVal(params.title, { type: "string" }),
      addressScVal(assetSac),
      i128ScVal(targetStroops),
      u32ScVal(params.splitWalletBps),
      u32ScVal(params.splitYieldBps),
      u32ScVal(params.splitSpendBps),
      addressScVal(yieldKp.publicKey()),
      addressScVal(spendKp.publicKey()),
    ],
  });

  const linkId = BigInt(String(reg.returnValue ?? 1001));
  const wAddress = encodeMuxedContractAddress(routerId, linkId);

  const dep = await invokeContractWithKeypair({
    keypair: payerKp,
    contractId: routerId,
    method: "deposit_muxed",
    args: [
      addressScVal(payerKp.publicKey()),
      muxedContractToScVal(routerId, linkId),
      addressScVal(assetSac),
      i128ScVal(depositStroops),
    ],
  });

  return {
    ok: true,
    linkId: linkId.toString(),
    muxedAddress: wAddress,
    accounts: {
      owner: ownerKp.publicKey(),
      payer: payerKp.publicKey(),
      yieldVault: yieldKp.publicKey(),
      spendSink: spendKp.publicKey(),
    },
    registerTx: {
      hash: reg.hash,
      explorerUrl: stellarExpertTxUrl(reg.hash),
    },
    depositMuxedTx: {
      hash: dep.hash,
      explorerUrl: stellarExpertTxUrl(dep.hash),
    },
    split: serializeBigInts(dep.returnValue),
  };
}

export async function runRouterDemoPayExistingLink(params: {
  linkId: string | bigint;
  amountXlm: number;
}) {
  const routerId = STELLAR_CONFIG.contracts.router;
  if (!routerId) throw new Error("ngpay_router not configured");

  const payerKp = Keypair.random();
  const funded = await fundTestnetAccount(payerKp.publicKey());
  if (!funded) {
    throw new Error("Friendbot temporarily busy — retry shortly.");
  }

  const idBig = BigInt(params.linkId);
  const wAddress = encodeMuxedContractAddress(routerId, idBig);
  const dep = await invokeContractWithKeypair({
    keypair: payerKp,
    contractId: routerId,
    method: "deposit_muxed",
    args: [
      addressScVal(payerKp.publicKey()),
      muxedContractToScVal(routerId, idBig),
      addressScVal(STELLAR_CONFIG.assets.xlmSac),
      i128ScVal(toStroops(params.amountXlm)),
    ],
  });

  return {
    ok: true,
    linkId: idBig.toString(),
    muxedAddress: wAddress,
    payer: payerKp.publicKey(),
    tx: {
      hash: dep.hash,
      explorerUrl: stellarExpertTxUrl(dep.hash),
    },
    split: serializeBigInts(dep.returnValue),
  };
}

export function encodeOrDecodeMuxed(
  action: "encode" | "decode",
  input: { contractId?: string; muxedId?: string | number; wAddress?: string }
) {
  if (action === "encode") {
    const cid = input.contractId || STELLAR_CONFIG.contracts.router;
    const wAddress = encodeMuxedContractAddress(cid, input.muxedId ?? "1001");
    return { contractId: cid, muxedId: String(input.muxedId ?? "1001"), wAddress };
  }
  const decoded = decodeMuxedContractAddress(input.wAddress || "");
  return { ...decoded, wAddress: (input.wAddress || "").trim() };
}

/* ============================================================================
 * 4. DELEGATED POLICY VAULT + REAL FIPS 204 CAP-87 ML-DSA-65 (`ngpay_policy_vault`)
 * ============================================================================ */
export async function getVaultState(opts?: {
  sponsor?: string;
  beneficiary?: string;
}) {
  const vaultId = STELLAR_CONFIG.contracts.policyVault;
  if (!vaultId) {
    return {
      deployed: false,
      vaultContractId: null,
      policy: null,
      hasPqGuardian: false,
      events: [] as Array<Record<string, unknown>>,
    };
  }

  const eventsPromise = fetchRecentContractEvents([vaultId], 15);
  let policy: Record<string, unknown> | null = null;
  let hasPqGuardian = false;

  if (opts?.sponsor && opts.sponsor.startsWith("G")) {
    const pqPromise = simulateRead<boolean>(vaultId, "has_pq_guardian", [
      addressScVal(opts.sponsor),
    ]).catch(() => false);

    const polPromise =
      opts.beneficiary && opts.beneficiary.startsWith("G")
        ? simulateRead<Record<string, unknown>>(vaultId, "get_policy", [
            addressScVal(opts.sponsor),
            addressScVal(opts.beneficiary),
          ]).catch(() => null)
        : Promise.resolve(null);

    const [pqRes, polRes] = await Promise.all([pqPromise, polPromise]);
    hasPqGuardian = Boolean(pqRes);
    if (polRes) policy = serializeBigInts(polRes);
  }

  const events = await eventsPromise;
  return {
    deployed: true,
    vaultContractId: vaultId,
    policy,
    hasPqGuardian,
    events: serializeBigInts(events),
  };
}

/**
 * Runs a 4-transaction LIVE Stellar Testnet Delegated Allowance + REAL FIPS 204 ML-DSA-65
 * Post-Quantum Emergency Freeze lifecycle:
 * 1. `create_allowance` (sponsor funds vault with rolling budget & merchant allowlist)
 * 2. `spend_allowance` (beneficiary spends directly to allowlisted merchant)
 * 3. `set_pq_guardian` (registers a REAL 1,952-byte FIPS 204 ML-DSA-65 public key)
 * 4. `pq_emergency_freeze` (executes a REAL 3,309-byte FIPS 204 ML-DSA-65 signature verified
 *    natively inside Stellar Protocol 30 `env.crypto().ml_dsa_65_verify` — submitted by a
 *    non-sponsor account to prove rescue even if the sponsor's Ed25519 key is compromised!)
 */
export async function runVaultDemoLifecycle(params: {
  weeklyCapXlm: number;
  fundXlm: number;
  spendXlm: number;
}) {
  const vaultId = STELLAR_CONFIG.contracts.policyVault;
  if (!vaultId) {
    throw new Error("ngpay_policy_vault contract ID is not configured yet.");
  }

  const sponsorKp = Keypair.random();
  const beneficiaryKp = Keypair.random();
  const merchantKp = Keypair.random();

  const funded = await Promise.all([
    fundTestnetAccount(sponsorKp.publicKey()),
    fundTestnetAccount(beneficiaryKp.publicKey()),
    fundTestnetAccount(merchantKp.publicKey()),
  ]);
  if (!funded[0] || !funded[1]) {
    throw new Error("Stellar Testnet Friendbot is temporarily busy — retry shortly.");
  }

  const xlmSac = STELLAR_CONFIG.assets.xlmSac;
  const allowlistScVal = xdr.ScVal.scvVec([
    addressScVal(merchantKp.publicKey()),
  ]);

  // 1. Sponsor creates & funds rolling allowance vault
  const createRes = await invokeContractWithKeypair({
    keypair: sponsorKp,
    contractId: vaultId,
    method: "create_allowance",
    args: [
      addressScVal(sponsorKp.publicKey()),
      addressScVal(beneficiaryKp.publicKey()),
      addressScVal(xlmSac),
      u64ScVal(7 * 86_400),
      i128ScVal(toStroops(params.weeklyCapXlm)),
      i128ScVal(toStroops(params.fundXlm)),
      allowlistScVal,
    ],
  });

  // 2. Beneficiary spends within cap directly to allowlisted merchant
  const spendAmount = Math.min(params.spendXlm, params.weeklyCapXlm);
  const spendRes = await invokeContractWithKeypair({
    keypair: beneficiaryKp,
    contractId: vaultId,
    method: "spend_allowance",
    args: [
      addressScVal(beneficiaryKp.publicKey()),
      addressScVal(sponsorKp.publicKey()),
      addressScVal(merchantKp.publicKey()),
      i128ScVal(toStroops(spendAmount)),
    ],
  });

  // 3. Sponsor registers a REAL FIPS 204 ML-DSA-65 (1,952-byte) post-quantum guardian key
  const pqKeys = generatePqGuardianKeypair();
  const pqRes = await invokeContractWithKeypair({
    keypair: sponsorKp,
    contractId: vaultId,
    method: "set_pq_guardian",
    args: [
      addressScVal(sponsorKp.publicKey()),
      bytesScVal(pqKeys.publicKeyBytes),
    ],
  });

  // 4. Sign and execute a REAL FIPS 204 ML-DSA-65 `pq_emergency_freeze` on Protocol 30!
  // Submitted by beneficiaryKp (no sponsor Ed25519 signature!) to prove PQ rescue.
  const pqSig = signPqEmergencyFreeze({
    secretKeyHex: pqKeys.secretKeyHex,
    sponsor: sponsorKp.publicKey(),
    beneficiary: beneficiaryKp.publicKey(),
    reason: "live-orbit-pq-verification",
  });

  const freezeRes = await invokeContractWithKeypair({
    keypair: beneficiaryKp,
    contractId: vaultId,
    method: "pq_emergency_freeze",
    args: [
      addressScVal(sponsorKp.publicKey()),
      addressScVal(beneficiaryKp.publicKey()),
      bytesScVal(pqSig.messageBytes),
      bytesScVal(pqSig.signatureBytes),
    ],
  });

  return {
    ok: true,
    accounts: {
      sponsor: sponsorKp.publicKey(),
      beneficiary: beneficiaryKp.publicKey(),
      merchant: merchantKp.publicKey(),
    },
    pqProof: {
      algorithm: "NIST FIPS 204 ML-DSA-65 (CAP-87)",
      context: PQ_FREEZE_CONTEXT,
      publicKeyBytes: pqKeys.publicKeyBytes.length,
      signatureBytes: pqSig.signatureBytes.length,
      message: pqSig.messageText,
      publicKeyPreview: `${pqKeys.publicKeyHex.slice(0, 24)}...${pqKeys.publicKeyHex.slice(-12)}`,
    },
    txs: {
      createAllowance: {
        hash: createRes.hash,
        explorerUrl: stellarExpertTxUrl(createRes.hash),
      },
      spendAllowance: {
        hash: spendRes.hash,
        explorerUrl: stellarExpertTxUrl(spendRes.hash),
      },
      setPqGuardian: {
        hash: pqRes.hash,
        explorerUrl: stellarExpertTxUrl(pqRes.hash),
      },
      pqEmergencyFreeze: {
        hash: freezeRes.hash,
        explorerUrl: stellarExpertTxUrl(freezeRes.hash),
      },
    },
    policyAfterFreeze: serializeBigInts(freezeRes.returnValue),
  };
}

/* ============================================================================
 * 5. SEP-24, CIRCLE CCTP v2 (DOMAIN 27), AND NEAR INTENTS -> STELLAR
 * ============================================================================ */
export const AFRICA_MAINNET_ANCHORS = [
  {
    name: "Paj Cash (NGN v2)",
    corridor: "NGN Bank Transfer (NIBSS) ↔ USDC (Paj Cash v2)",
    standard: "REST API v2 · Virtual NUBAN · Live NGN Rates",
    url: "https://paj.cash",
  },
  {
    name: "LinkIO (NGNC)",
    corridor: "NGN ↔ NGNC / USDC (Stellar Native)",
    standard: "SEP-24 · SEP-31 · SDEX Orderbook",
    url: "https://linkio.world",
  },
  {
    name: "Yellow Card",
    corridor: "NGN / GHS / KES / ZAR ↔ Stellar USDC",
    standard: "Licensed Pan-African Anchor & Payments API",
    url: "https://yellowcard.io",
  },
  {
    name: "MoneyGram Access",
    corridor: "Global Cash-In / Cash-Out ↔ Stellar USDC",
    standard: "SEP-24 Hosted Ramp",
    url: "https://moneygram.com",
  },
];

export async function getSep24Snapshot(domain?: string) {
  const anchor = await discoverSep24Anchor(
    domain || STELLAR_CONFIG.sep24AnchorDomain
  );
  return {
    anchor,
    africaMainnetAnchors: AFRICA_MAINNET_ANCHORS,
  };
}

export async function startDemoSep24Session(params: {
  domain?: string;
  kind: "deposit" | "withdraw";
  assetCode: string;
  amount?: string;
}) {
  return launchSep24WithKeypair({
    domain: params.domain || STELLAR_CONFIG.sep24AnchorDomain,
    kind: params.kind,
    assetCode: params.assetCode,
    amount: params.amount,
  });
}

export async function getBridgeSnapshot() {
  const { stellarDestinations, origins } = await getStellarCrossChainTokens();
  return {
    cctp: {
      stellarDomain: STELLAR_CONFIG.cctp.stellarDomain,
      tokenMessengerMinter: STELLAR_CONFIG.cctp.tokenMessengerMinter,
      messageTransmitter: STELLAR_CONFIG.cctp.messageTransmitter,
      cctpForwarder: STELLAR_CONFIG.cctp.cctpForwarder,
      irisSandboxApi: "https://iris-api-sandbox.circle.com/v2/messages",
      sourceDomains: [
        { name: "Ethereum Sepolia", domain: 0, token: "USDC" },
        { name: "Arbitrum Sepolia", domain: 3, token: "USDC" },
        { name: "Base Sepolia", domain: 6, token: "USDC" },
        { name: "Solana Devnet", domain: 5, token: "USDC" },
      ],
    },
    nearIntents: {
      stellarDestinations,
      origins,
      liveDepositEnabled: Boolean(process.env.NEAR_INTENTS_JWT),
    },
  };
}

export async function lookupCctpAttestation(
  sourceDomain: number,
  transactionHash: string
) {
  const url = `https://iris-api-sandbox.circle.com/v2/messages/${sourceDomain}?transactionHash=${encodeURIComponent(
    transactionHash.trim()
  )}`;
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  return {
    status: res.status,
    ok: res.ok,
    url,
    data,
  };
}

export async function createWalletDemo() {
  const kp = Keypair.random();
  const funded = await fundTestnetAccount(kp.publicKey());
  const balances = funded
    ? await getAccountBalances(kp.publicKey())
    : { funded: false, xlm: 0, usdc: 0, balances: [] };
  return {
    publicKey: kp.publicKey(),
    // Testnet-only ephemeral signer so browser & Telegram Mini App users can sign real Testnet txs!
    testnetSecret: kp.secret(),
    ...balances,
  };
}

export {
  quoteAnyChainToStellar,
  getAccountBalances,
  fundTestnetAccount,
  getPajSnapshot,
  getPajLiveRates,
  getPajNigerianBanks,
  createPajStellarOnrampOrder,
  createPajStellarOfframpOrder,
  getPajOrderStatus,
  verifyPajWebhookSignature,
};
