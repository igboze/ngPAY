import { Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import {
  encodeOrDecodeMuxed,
  fundTestnetAccount,
  getAccountBalances,
  getBridgeSnapshot,
  getOracleSnapshot,
  getOrbitHealth,
  getRouterLinkById,
  getRouterState,
  getSep24Snapshot,
  getVaultState,
  lookupCctpAttestation,
  quoteAnyChainToStellar,
  runRouterDemoPayExistingLink,
  runRouterDemoSplit,
  runVaultDemoLifecycle,
  serializeBigInts,
  startDemoSep24Session,
} from "./orbit-service";
import {
  addressScVal,
  i128ScVal,
  invokeContractWithKeypair,
  linkModeScVal,
  u32ScVal,
} from "./soroban-client";
import {
  encodeMuxedContractAddress,
  muxedContractToScVal,
} from "./muxed";
import { launchSep24WithKeypair } from "./sep24";
import { getOrProvisionTelegramWallet } from "./telegram-wallet";
import { formatNgn, formatUsd, fromStroops, shortenStellar, toStroops } from "./format";
import {
  STELLAR_CONFIG,
  stellarExpertAccountUrl,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "./stellar-config";

export interface TelegramInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

export interface TelegramReply {
  text: string;
  buttons?: TelegramInlineButton[][];
}

export const TELEGRAM_COMMANDS = [
  { command: "start", description: "Create your wallet & open ngPAY Orbit" },
  { command: "wallet", description: "View your Stellar Testnet wallet & balance" },
  { command: "oracles", description: "Live FX Guard rates & dual-oracle spread" },
  { command: "quote", description: "Convert NGN to USD/XLM (e.g. /quote 50000)" },
  { command: "links", description: "List active Orbit Links on Stellar Testnet" },
  { command: "split", description: "Create & test a 3-way auto-split from your wallet" },
  { command: "muxed", description: "Encode link ID or decode W... address" },
  { command: "pay", description: "Pay an Orbit Link from your wallet (e.g. /pay 1001 15)" },
  { command: "vault", description: "Inspect an Orbit Vault weekly budget" },
  { command: "pqfreeze", description: "Run live Orbit Vault + ML-DSA-65 freeze test" },
  { command: "sep24", description: "Launch live Testnet SEP-24 cash ramp" },
  { command: "bridge", description: "Preview cross-chain quote into Stellar (adapter)" },
];

const DEFAULT_SPONSOR =
  "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ";
const DEFAULT_BENEFICIARY =
  "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT";
const DEFAULT_YIELD =
  "GBM7YLQ23R6PZKBYSEYTZD7EPEPPLZBWXGTQPC7L4PNEG55DGLKFW5GV";
const DEFAULT_SPEND =
  "GAJFGWSRXR7AWFHL4RLK5SI2OR7PSD4SGGC5GRMFGLQNVLL3XXJCETC4";

function getAppBaseUrl(override?: string): string {
  const raw =
    override ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://ngpay-orbit.igbozeigboze.workers.dev";
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    return raw.replace(/\/$/, "");
  }
  return `https://${raw.replace(/\/$/, "")}`;
}

function miniAppBtn(
  label: string,
  path: string,
  baseUrl: string
): TelegramInlineButton {
  const full = `${baseUrl}${path}`;
  if (full.startsWith("https://")) {
    return { text: label, web_app: { url: full } };
  }
  return { text: label, url: full };
}

/**
 * Unified command & callback dispatcher shared by BOTH:
 * 1. Live Telegram Bot Webhook (`POST /api/telegram/webhook`)
 * 2. Interactive Bot Simulator on `/telegram`
 * Automatically generates and funds a persistent personal Stellar Testnet wallet
 * for each Telegram user upon `/start`.
 */
export async function handleTelegramInput(params: {
  input: string;
  baseUrl?: string;
  userId?: string | number;
}): Promise<TelegramReply> {
  const baseUrl = getAppBaseUrl(params.baseUrl);
  const raw = params.input.trim();
  const normalized = raw.replace(/^\/+/, "").trim();
  const parts = normalized.split(/\s+/);
  const cmd = (parts[0] || "start").toLowerCase().split("@")[0];
  const args = parts.slice(1);
  const effectiveUserId = params.userId ? String(params.userId) : "web-sim-guest";

  try {
    // 1. /start — Automatically provisions & funds the user's personal Stellar Testnet wallet!
    if (cmd === "start" || cmd === "menu" || cmd === "help" || cmd === "status") {
      const [userWallet, health, oracles, router] = await Promise.all([
        getOrProvisionTelegramWallet(effectiveUserId),
        getOrbitHealth(),
        getOracleSnapshot(),
        getRouterState(),
      ]);

      const ledgerStr = health.latestLedger
        ? `Ledger #${health.latestLedger.sequence.toLocaleString()} (Protocol ${health.latestLedger.protocolVersion})`
        : "Stellar Testnet";

      const walletHeadline = userWallet.newlyCreated
        ? `*Your Stellar Testnet Wallet Was Created & Funded*`
        : `*Your Stellar Testnet Wallet*`;

      const spread = oracles.guardedOnChain.xlmGuard?.spread_bps;
      const text = [
        `*ngPAY Orbit — Money that routes itself.*`,
        `One link. Every destination. (Web + Telegram · Live on Stellar Testnet)`,
        ``,
        walletHeadline,
        `Address: \`${userWallet.publicKey}\``,
        `Balance: *${userWallet.xlm.toFixed(2)} XLM* · *${userWallet.usdc.toFixed(2)} USDC*`,
        ``,
        `*FX Guard:* ${formatNgn(oracles.fx.ngnPerUsd)} / $1 USD · XLM ${formatUsd(oracles.crypto.xlmUsd, 4)} (Spread ${spread ?? 0} bps)`,
        `*Network:* ${ledgerStr} · ${router.stats.total_links} active Orbit Links`,
        ``,
        `Choose an action below or open the full *ngPAY Orbit* Mini App:`,
      ].join("\n");

      return {
        text,
        buttons: [
          [miniAppBtn("Open ngPAY Orbit Mini App", "/", baseUrl)],
          [
            { text: "My Wallet", callback_data: "wallet" },
            { text: "Orbit Links", callback_data: "links" },
          ],
          [
            { text: "Create & Split 25 XLM", callback_data: "split 25" },
            { text: "Orbit Vault", callback_data: "vault" },
          ],
          [
            { text: "FX Guard Rates", callback_data: "oracles" },
            { text: "Testnet SEP-24 Ramp", callback_data: "sep24" },
          ],
          [
            { text: "Cross-Chain Quote", callback_data: "bridge 25" },
            { text: "Test Guardian Freeze", callback_data: "pqfreeze" },
          ],
        ],
      };
    }

    // 2. /wallet [G...] or /fund [G...]
    if (cmd === "wallet" || cmd === "fund") {
      if (cmd === "fund") {
        const targetAddr = args[0]?.startsWith("G")
          ? args[0]
          : (await getOrProvisionTelegramWallet(effectiveUserId)).publicKey;
        const ok = await fundTestnetAccount(targetAddr);
        const bal = await getAccountBalances(targetAddr);
        return {
          text: [
            `*Stellar Testnet Top-Up:* ${ok ? "Funded (+10,000 XLM)" : "Already funded or Friendbot busy"}`,
            `Address: \`${targetAddr}\``,
            `Balance: *${bal.xlm.toFixed(2)} XLM*`,
          ].join("\n"),
          buttons: [
            [{ text: "View Wallet", callback_data: "wallet" }],
            [miniAppBtn("Open ngPAY Orbit", "/", baseUrl)],
          ],
        };
      }

      if (args[0]?.startsWith("G")) {
        const bal = await getAccountBalances(args[0]);
        return {
          text: [
            `*Stellar Testnet Account Lookup*`,
            `Address: \`${args[0]}\``,
            `Status: ${bal.funded ? "Active on Testnet" : "Unfunded"}`,
            `XLM: *${bal.xlm.toFixed(2)} XLM* · USDC: *${bal.usdc.toFixed(2)} USDC*`,
          ].join("\n"),
          buttons: [
            [{ text: "Add Free Testnet XLM", callback_data: `fund ${args[0]}` }],
            [
              {
                text: "Check on Ledger",
                url: stellarExpertAccountUrl(args[0]),
              },
            ],
          ],
        };
      }

      const w = await getOrProvisionTelegramWallet(effectiveUserId);
      return {
        text: [
          `*Your Personal ngPAY Orbit Wallet (Stellar Testnet)*`,
          ``,
          `Address: \`${w.publicKey}\``,
          `Status: ${w.funded ? "Active on Stellar Testnet" : "Pending activation"}`,
          `Balance: *${w.xlm.toFixed(2)} XLM* · *${w.usdc.toFixed(2)} USDC*`,
          ``,
          `This wallet is linked to your Telegram account for Testnet payments, Orbit Links, and SEP-24 tests.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Refresh Balance", callback_data: "wallet" },
            { text: "Top Up Testnet XLM", callback_data: `fund ${w.publicKey}` },
          ],
          [
            {
              text: "Check Wallet on Ledger",
              url: stellarExpertAccountUrl(w.publicKey),
            },
            miniAppBtn("Open Mini App", "/", baseUrl),
          ],
        ],
      };
    }

    // 3. /oracles or /quote <NGN>
    if (cmd === "oracles" || cmd === "quote") {
      const o = await getOracleSnapshot();
      const ngnAmt = Number(args[0] || 50000);
      const validNgn = Number.isFinite(ngnAmt) && ngnAmt > 0 ? ngnAmt : 50000;
      const usdEq = validNgn / o.fx.ngnPerUsd;
      const xlmEq = o.crypto.xlmUsd ? usdEq / o.crypto.xlmUsd : 0;

      const xlmSpread = o.guardedOnChain.xlmGuard?.spread_bps ?? 0;
      const eurSpread = o.guardedOnChain.eurGuard?.spread_bps ?? 0;

      return {
        text: [
          `*FX Guard — Live on Stellar Testnet*`,
          `Live USD/NGN with a dual-oracle circuit breaker. If feeds disagree, it stops.`,
          ``,
          `- USD / NGN: *${formatNgn(o.fx.ngnPerUsd)}*`,
          `- EUR / USD: *${formatUsd(o.fx.eurUsd, 4)}* (Guard spread: ${eurSpread} bps)`,
          `- GBP / USD: *${formatUsd(o.fx.gbpUsd, 4)}*`,
          `- XLM / USD: *${formatUsd(o.crypto.xlmUsd, 4)}* (Guard spread: ${xlmSpread} bps)`,
          ``,
          `*Conversion Estimate:*`,
          `${formatNgn(validNgn)} = *${formatUsd(usdEq)} USD* = *${xlmEq.toFixed(1)} XLM*`,
        ].join("\n"),
        buttons: [
          [
            { text: "Quote 100,000 NGN", callback_data: "quote 100000" },
            { text: "Quote 500,000 NGN", callback_data: "quote 500000" },
          ],
          [
            miniAppBtn("Open Orbit Rails", "/rails", baseUrl),
            {
              text: "Verify on Ledger",
              url: stellarExpertContractUrl(STELLAR_CONFIG.contracts.oracleGuard),
            },
          ],
        ],
      };
    }

    // 4. /links or /link <id>
    if (cmd === "links" || cmd === "link") {
      if (cmd === "link" && args[0]) {
        const res = await getRouterLinkById(args[0]);
        const l = res.link as Record<string, unknown>;
        return {
          text: [
            `*Orbit Link #${l.id} — ${l.title}*`,
            `Received: *${fromStroops(String(l.funded_amount)).toFixed(1)} / ${fromStroops(String(l.target_amount)).toFixed(1)} XLM* (${l.contributions} payments)`,
            `Split: *${Number(l.split_wallet_bps) / 100} WALLET · ${Number(l.split_yield_bps) / 100} YIELD · ${Number(l.split_spend_bps) / 100} SPEND*`,
            `W... Address: \`${res.muxedAddress}\``,
          ].join("\n"),
          buttons: [
            [
              miniAppBtn(`Open Checkout #${l.id}`, `/pay/${l.id}`, baseUrl),
              { text: "Pay 15 XLM From My Wallet", callback_data: `pay ${l.id} 15` },
            ],
          ],
        };
      }

      const state = await getRouterState();
      const lines = state.links.slice(0, 5).map((rawLink) => {
        const l = rawLink as Record<string, unknown>;
        return `- *#${l.id}* ${l.title} — ${fromStroops(String(l.funded_amount)).toFixed(1)} XLM (${Number(l.split_wallet_bps) / 100}/${Number(l.split_yield_bps) / 100}/${Number(l.split_spend_bps) / 100})`;
      });

      return {
        text: [
          `*Orbit Links — Live on Stellar Testnet*`,
          `Active: *${state.stats.total_links}* · Settled splits: *${state.stats.total_deposits}* · Volume: *${fromStroops(state.stats.total_volume).toFixed(1)} XLM*`,
          ``,
          ...(lines.length ? lines : ["No links created yet."]),
          ``,
          `Use \`/link 1001\`, \`/pay 1001 15\`, or \`/split 25\` to route a payment from your wallet.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Create & Split 25 XLM", callback_data: "split 25" },
            { text: "Inspect Link #1001", callback_data: "link 1001" },
          ],
          [miniAppBtn("Open Orbit Links", "/links", baseUrl)],
        ],
      };
    }

    // 5. /muxed <id | W...>
    if (cmd === "muxed") {
      const target = args[0] || "1001";
      if (target.startsWith("W")) {
        const dec = encodeOrDecodeMuxed("decode", { wAddress: target });
        return {
          text: [
            `*Decoded CAP-84 W... Payment Address*`,
            `Contract: \`${dec.contractId}\``,
            `Orbit Link ID: *#${dec.muxedId}*`,
          ].join("\n"),
          buttons: [
            [miniAppBtn(`Open Checkout #${dec.muxedId}`, `/pay/${dec.muxedId}`, baseUrl)],
          ],
        };
      }
      const enc = encodeOrDecodeMuxed("encode", { muxedId: target });
      return {
        text: [
          `*Encoded CAP-84 W... Payment Address*`,
          `Orbit Link ID: *#${enc.muxedId}*`,
          `W... Address: \`${enc.wAddress}\``,
        ].join("\n"),
        buttons: [[miniAppBtn("Open Orbit Links", "/links", baseUrl)]],
      };
    }

    // 6. /split [amountXlm] — Creates an Orbit Link owned by the user's Telegram wallet & routes a live payment!
    if (cmd === "split" || cmd === "newlink") {
      const amount = Math.min(200, Math.max(1, Number(args[0] || 25)));
      const routerId = STELLAR_CONFIG.contracts.router;
      const userWallet = await getOrProvisionTelegramWallet(effectiveUserId);

      if (userWallet.funded && routerId) {
        const assetSac = STELLAR_CONFIG.assets.xlmSac;
        const reg = await invokeContractWithKeypair({
          keypair: userWallet.keypair,
          contractId: routerId,
          method: "register_link",
          args: [
            addressScVal(userWallet.publicKey),
            linkModeScVal("FreelancerInvoice"),
            nativeToScVal("Telegram Orbit Link", { type: "string" }),
            addressScVal(assetSac),
            i128ScVal(toStroops(amount * 2)),
            u32ScVal(6000),
            u32ScVal(2500),
            u32ScVal(1500),
            addressScVal(DEFAULT_YIELD),
            addressScVal(DEFAULT_SPEND),
          ],
        });

        const linkId = BigInt(String(reg.returnValue ?? 1001));
        const wAddress = encodeMuxedContractAddress(routerId, linkId);

        const dep = await invokeContractWithKeypair({
          keypair: userWallet.keypair,
          contractId: routerId,
          method: "deposit_muxed",
          args: [
            addressScVal(userWallet.publicKey),
            muxedContractToScVal(routerId, linkId),
            addressScVal(assetSac),
            i128ScVal(toStroops(amount)),
          ],
        });
        const split = serializeBigInts(dep.returnValue) as Record<string, string>;

        return {
          text: [
            `*Settled From Your Wallet — Orbit Link #${linkId.toString()}*`,
            `Don't trust the screenshot. Check the ledger.`,
            ``,
            `Owner: \`${shortenStellar(userWallet.publicKey, 5)}\``,
            `Payment: *${amount} XLM*`,
            `Split: *${fromStroops(split.to_wallet || "0").toFixed(2)} WALLET · ${fromStroops(split.to_yield || "0").toFixed(2)} YIELD · ${fromStroops(split.to_spend || "0").toFixed(2)} SPEND*`,
            `W... Address: \`${wAddress}\``,
            `Receipt: \`${shortenStellar(dep.hash, 6)}\``,
          ].join("\n"),
          buttons: [
            [
              { text: "Verify Split on Ledger", url: stellarExpertTxUrl(dep.hash) },
              miniAppBtn(`Open Checkout #${linkId.toString()}`, `/pay/${linkId.toString()}`, baseUrl),
            ],
          ],
        };
      }

      const res = await runRouterDemoSplit({
        title: "Telegram Auto-Split Link",
        mode: "FreelancerInvoice",
        depositXlm: amount,
        splitWalletBps: 6000,
        splitYieldBps: 2500,
        splitSpendBps: 1500,
      });
      const split = res.split as Record<string, string>;
      return {
        text: [
          `*Settled on Stellar Testnet — Orbit Link #${res.linkId}*`,
          `Payment: *${amount} XLM*`,
          `Split: *${fromStroops(split.to_wallet || "0").toFixed(2)} WALLET · ${fromStroops(split.to_yield || "0").toFixed(2)} YIELD · ${fromStroops(split.to_spend || "0").toFixed(2)} SPEND*`,
          `W... Address: \`${res.muxedAddress}\``,
          `Receipt: \`${shortenStellar(res.depositMuxedTx.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            { text: "Verify Split on Ledger", url: res.depositMuxedTx.explorerUrl },
            miniAppBtn(`Open Checkout #${res.linkId}`, `/pay/${res.linkId}`, baseUrl),
          ],
        ],
      };
    }

    // 7. /pay <linkId> [amountXlm] — Pays an Orbit Link directly from the user's Telegram wallet!
    if (cmd === "pay") {
      const linkId = args[0] || "1001";
      const amount = Math.min(200, Math.max(1, Number(args[1] || 15)));
      const routerId = STELLAR_CONFIG.contracts.router;
      const userWallet = await getOrProvisionTelegramWallet(effectiveUserId);

      if (userWallet.funded && routerId) {
        const idBig = BigInt(linkId);
        const dep = await invokeContractWithKeypair({
          keypair: userWallet.keypair,
          contractId: routerId,
          method: "deposit_muxed",
          args: [
            addressScVal(userWallet.publicKey),
            muxedContractToScVal(routerId, idBig),
            addressScVal(STELLAR_CONFIG.assets.xlmSac),
            i128ScVal(toStroops(amount)),
          ],
        });
        const split = serializeBigInts(dep.returnValue) as Record<string, string>;
        return {
          text: [
            `*Paid Orbit Link #${idBig.toString()} From Your Wallet*`,
            `Sender: \`${shortenStellar(userWallet.publicKey, 5)}\``,
            `Amount: *${amount} XLM*`,
            `Split: *${fromStroops(split.to_wallet || "0").toFixed(2)} WALLET · ${fromStroops(split.to_yield || "0").toFixed(2)} YIELD · ${fromStroops(split.to_spend || "0").toFixed(2)} SPEND*`,
            `Receipt: \`${shortenStellar(dep.hash, 6)}\``,
          ].join("\n"),
          buttons: [
            [
              { text: "Check Ledger", url: stellarExpertTxUrl(dep.hash) },
              miniAppBtn(`Open Checkout #${idBig.toString()}`, `/pay/${idBig.toString()}`, baseUrl),
            ],
          ],
        };
      }

      const res = await runRouterDemoPayExistingLink({
        linkId,
        amountXlm: amount,
      });
      const split = res.split as Record<string, string>;
      return {
        text: [
          `*Paid Orbit Link #${res.linkId} on Stellar Testnet*`,
          `Amount: *${amount} XLM*`,
          `Split: *${fromStroops(split.to_wallet || "0").toFixed(2)} WALLET · ${fromStroops(split.to_yield || "0").toFixed(2)} YIELD · ${fromStroops(split.to_spend || "0").toFixed(2)} SPEND*`,
          `Receipt: \`${shortenStellar(res.tx.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            { text: "Check Ledger", url: res.tx.explorerUrl },
            miniAppBtn(`Open Checkout #${res.linkId}`, `/pay/${res.linkId}`, baseUrl),
          ],
        ],
      };
    }

    // 8. /vault [sponsor] [beneficiary]
    if (cmd === "vault") {
      const sponsor = args[0]?.startsWith("G") ? args[0] : DEFAULT_SPONSOR;
      const beneficiary = args[1]?.startsWith("G")
        ? args[1]
        : DEFAULT_BENEFICIARY;
      const state = await getVaultState({ sponsor, beneficiary });
      const p = state.policy as Record<string, unknown> | null;

      if (!p) {
        return {
          text: [
            `*Orbit Vault — Live on Stellar Testnet*`,
            `No budget found for (${shortenStellar(sponsor, 4)}, ${shortenStellar(beneficiary, 4)}).`,
            `Run \`/pqfreeze\` to test a full budget + post-quantum emergency lock walkthrough on Testnet.`,
          ].join("\n"),
          buttons: [
            [{ text: "Run Guardian Freeze Test", callback_data: "pqfreeze" }],
            [miniAppBtn("Open Orbit Vault", "/vault", baseUrl)],
          ],
        };
      }

      return {
        text: [
          `*Orbit Vault — Active Budget (Stellar Testnet)*`,
          `Balance: *${fromStroops(String(p.balance)).toFixed(2)} XLM*`,
          `Period Spend: *${fromStroops(String(p.window_spent)).toFixed(1)} / ${fromStroops(String(p.max_per_period)).toFixed(1)} XLM*`,
          `Status: *${p.frozen ? "FROZEN" : "ACTIVE"}* · Backup Guardian (ML-DSA-65): *${state.hasPqGuardian ? "ON" : "OFF"}*`,
        ].join("\n"),
        buttons: [
          [{ text: "Run Guardian Freeze Test", callback_data: "pqfreeze" }],
          [miniAppBtn("Manage in Orbit Vault", "/vault", baseUrl)],
        ],
      };
    }

    // 9. /pqfreeze
    if (cmd === "pqfreeze" || cmd === "vaultdemo") {
      const res = await runVaultDemoLifecycle({
        fundXlm: 100,
        weeklyCapXlm: 50,
        spendXlm: 20,
      });
      return {
        text: [
          `*Orbit Vault + Backup Guardian Lock Settled (Stellar Testnet)*`,
          `Don't trust the screenshot. Check the ledger.`,
          ``,
          `1. Weekly budget funded: \`${shortenStellar(res.txs.createAllowance.hash, 6)}\``,
          `2. Approved merchant purchase: \`${shortenStellar(res.txs.spendAllowance.hash, 6)}\``,
          `3. Backup guardian bound (ML-DSA-65, 1,952B): \`${shortenStellar(res.txs.setPqGuardian.hash, 6)}\``,
          `4. Emergency lock verified on-chain (3,309B sig): \`${shortenStellar(res.txs.pqEmergencyFreeze.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            { text: "Verify Guardian Lock", url: res.txs.pqEmergencyFreeze.explorerUrl },
            miniAppBtn("Open Orbit Vault", "/vault", baseUrl),
          ],
        ],
      };
    }

    // 10. /sep24, /deposit, /withdraw (authenticates with the user's personal Telegram Testnet wallet!)
    if (cmd === "sep24" || cmd === "deposit" || cmd === "withdraw") {
      if (cmd === "deposit" || cmd === "withdraw") {
        const asset = (args[0] || "SRT").toUpperCase();
        const userWallet = await getOrProvisionTelegramWallet(effectiveUserId);
        const session = userWallet.funded
          ? await launchSep24WithKeypair({
              kind: cmd,
              assetCode: asset,
              keypair: userWallet.keypair as Keypair,
            })
          : await startDemoSep24Session({
              kind: cmd,
              assetCode: asset,
            });
        return {
          text: [
            `*Testnet SEP-24 ${cmd.toUpperCase()} Ready (${session.assetCode})*`,
            `Account: \`${shortenStellar(session.account, 5)}\``,
            `Anchor: \`${session.domain}\` (Stellar Testnet reference anchor)`,
            `Session ID: \`${session.transactionId}\``,
            `Open the interactive page below to complete the test flow.`,
          ].join("\n"),
          buttons: [
            [{ text: `Open ${session.domain} ${cmd}`, url: session.interactiveUrl }],
            [miniAppBtn("Open Orbit Rails", "/rails", baseUrl)],
          ],
        };
      }

      const snap = await getSep24Snapshot();
      const assets =
        Object.keys(snap.anchor.depositAssets).join(", ") || "SRT, USDC, native";
      return {
        text: [
          `*Orbit Rails — Cash-In & Cash-Out (SEP-24)*`,
          `- Live on Testnet: \`${snap.anchor.domain}\` (${assets})`,
          `- Mainnet Adapters (not live yet): LinkIO (NGNC), Yellow Card, MoneyGram`,
          ``,
          `Launch a live Testnet deposit or withdrawal session linked to your wallet:`,
        ].join("\n"),
        buttons: [
          [
            { text: "Testnet Deposit SRT", callback_data: "deposit SRT" },
            { text: "Testnet Withdraw SRT", callback_data: "withdraw SRT" },
          ],
          [miniAppBtn("Open Orbit Rails", "/rails", baseUrl)],
        ],
      };
    }

    // 11. /bridge or /cctp
    if (cmd === "bridge" || cmd === "cctp") {
      if (cmd === "cctp" && args[1]) {
        const dom = Number(args[0] || 0);
        const res = await lookupCctpAttestation(dom, args[1]);
        return {
          text: [
            `*Circle CCTP v2 Sandbox Lookup (Domain ${dom})*`,
            `HTTP ${res.status}`,
            `\`${JSON.stringify(res.data).slice(0, 260)}\``,
          ].join("\n"),
          buttons: [[miniAppBtn("Open Orbit Rails", "/rails", baseUrl)]],
        };
      }

      const [snap, userWallet] = await Promise.all([
        getBridgeSnapshot(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);
      const usd = Number(args[0] || 25);
      let quoteLine = `Live solver quote origins: *${snap.nearIntents.origins.length}* tokens -> Stellar`;

      const origin = snap.nearIntents.origins[0];
      const dest =
        snap.nearIntents.stellarDestinations.find(
          (d) => d.symbol.toUpperCase() === "USDC"
        ) || snap.nearIntents.stellarDestinations[0];

      if (origin && dest) {
        try {
          const q = (await quoteAnyChainToStellar({
            originAsset: origin.assetId,
            destinationAsset: dest.assetId,
            destinationDecimals: dest.decimals,
            exactOutAmount: usd > 0 ? usd : 25,
            recipientStellarAddress: userWallet.publicKey,
            refundAddress: "0x000000000000000000000000000000000000dEaD",
            dry: true,
          })) as {
            quote?: {
              amountInFormatted?: string;
              amountOutFormatted?: string;
              timeEstimate?: number;
            };
            amountInFormatted?: string;
            amountOutFormatted?: string;
            timeEstimate?: number;
          };
          const qObj = q.quote || q;
          if (qObj.amountInFormatted) {
            quoteLine = `*Live Quote Preview (${origin.chainLabel} ${origin.symbol} -> Stellar ${dest.symbol}):*\nSend *${qObj.amountInFormatted}* -> Receive *${qObj.amountOutFormatted}* (~${qObj.timeEstimate || 15}s)`;
          }
        } catch {
          // keep summary line
        }
      }

      return {
        text: [
          `*Orbit Rails — Cross-Chain Quotes (Mainnet Adapter Stage)*`,
          `Recipient: \`${shortenStellar(userWallet.publicKey, 5)}\``,
          ``,
          quoteLine,
          ``,
          `Circle CCTP v2 Stellar Domain ${snap.cctp.stellarDomain} sandbox lookup is available via \`/cctp <domain> <txHash>\`.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Preview $50 Quote", callback_data: "bridge 50" },
            { text: "Preview $250 Quote", callback_data: "bridge 250" },
          ],
          [miniAppBtn("Open Orbit Rails", "/rails", baseUrl)],
        ],
      };
    }

    return {
      text: `Unknown command \`/${cmd}\`. Send \`/start\` to open *ngPAY Orbit*.`,
      buttons: [[{ text: "Open ngPAY Orbit Menu", callback_data: "start" }]],
    };
  } catch (err) {
    return {
      text: `Request failed: ${err instanceof Error ? err.message : "Unknown error"}`,
      buttons: [[{ text: "Back to Menu", callback_data: "start" }]],
    };
  }
}

export async function sendTelegramApi(
  method: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return { ok: false, description: "TELEGRAM_BOT_TOKEN is not set" };
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as {
    ok: boolean;
    result?: unknown;
    description?: string;
  };
}
