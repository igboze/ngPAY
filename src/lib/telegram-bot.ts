import {
  createWalletDemo,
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
  startDemoSep24Session,
} from "./orbit-service";
import { formatNgn, formatUsd, fromStroops, shortenStellar } from "./format";
import { STELLAR_CONFIG, stellarExpertContractUrl } from "./stellar-config";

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
  { command: "start", description: "Launch ngPAY Orbit Hub & Mini App" },
  { command: "wallet", description: "Create Testnet wallet or check G... balance" },
  { command: "oracles", description: "Live Reflector FX & Dual-Oracle spread" },
  { command: "quote", description: "Convert NGN to Stellar USDC/XLM (e.g. /quote 50000)" },
  { command: "links", description: "List on-chain CAP-84 W... payment links" },
  { command: "split", description: "Run live Testnet CAP-84 W... atomic 3-way split" },
  { command: "muxed", description: "Encode link ID or decode W... address" },
  { command: "pay", description: "Pay existing link ID (e.g. /pay 1001 15)" },
  { command: "vault", description: "Inspect Delegated Policy Vault & ML-DSA-65" },
  { command: "pqfreeze", description: "Run live 4-tx Delegated Vault + ML-DSA-65 Freeze" },
  { command: "sep24", description: "Launch live SEP-10 + SEP-24 deposit/withdraw ramp" },
  { command: "bridge", description: "Circle CCTP Domain 27 & NEAR Intents quote" },
];

const DEFAULT_SPONSOR =
  "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ";
const DEFAULT_BENEFICIARY =
  "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT";

function getAppBaseUrl(override?: string): string {
  const raw =
    override ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.RAILWAY_PUBLIC_DOMAIN ||
    "http://localhost:3000";
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    return raw.replace(/\/$/, "");
  }
  return `https://${raw.replace(/\/$/, "")}`;
}

function miniAppBtn(label: string, path: string, baseUrl: string): TelegramInlineButton {
  const full = `${baseUrl}${path}`;
  // Telegram requires HTTPS for web_app buttons; fall back to url on localhost
  if (full.startsWith("https://")) {
    return { text: label, web_app: { url: full } };
  }
  return { text: label, url: full };
}

/**
 * Unified command & callback dispatcher used by BOTH:
 * 1. Live Telegram Bot Webhook (`POST /api/telegram/webhook`)
 * 2. Interactive Bot Simulator on `/telegram` (100% identical responses!)
 */
export async function handleTelegramInput(params: {
  input: string;
  baseUrl?: string;
}): Promise<TelegramReply> {
  const baseUrl = getAppBaseUrl(params.baseUrl);
  const raw = params.input.trim();
  const normalized = raw.replace(/^\/+/, "").trim();
  const parts = normalized.split(/\s+/);
  const cmd = (parts[0] || "start").toLowerCase().split("@")[0];
  const args = parts.slice(1);

  try {
    // 1. /start or /menu or /status
    if (cmd === "start" || cmd === "menu" || cmd === "help" || cmd === "status") {
      const [health, oracles, router] = await Promise.all([
        getOrbitHealth(),
        getOracleSnapshot(),
        getRouterState(),
      ]);
      const ledgerStr = health.latestLedger
        ? `Ledger #${health.latestLedger.sequence.toLocaleString()} (Protocol v${health.latestLedger.protocolVersion} "Bell")`
        : "Stellar Testnet Protocol 30";

      const spread = oracles.guardedOnChain.xlmGuard?.spread_bps;
      const text = [
        `🪐 *ngPAY Orbit — Stellar Protocol 30 ("Bell")*`,
        `100% Web + Telegram Parity · Zero-DB On-Chain OS`,
        ``,
        `📡 *Network:* ${ledgerStr}`,
        `💱 *USD/NGN:* ${formatNgn(oracles.fx.ngnPerUsd)} · *XLM:* ${formatUsd(oracles.crypto.xlmUsd, 4)}`,
        `🛡 *Dual-Oracle Guard:* EUR ${formatUsd(oracles.fx.eurUsd, 4)} · Spread ${spread ?? 0} bps ✓`,
        `🔗 *Router Stats:* ${router.stats.total_links} W... Links · ${router.stats.total_deposits} Auto-Splits · ${fromStroops(router.stats.total_volume).toFixed(1)} XLM`,
        ``,
        `Tap any button below or open the full *Mini App* directly inside Telegram:`,
      ].join("\n");

      return {
        text,
        buttons: [
          [miniAppBtn("🚀 Open ngPAY Orbit Mini App", "/", baseUrl)],
          [
            { text: "🔗 W... Links", callback_data: "links" },
            { text: "⚡ Run Live Split", callback_data: "split 25" },
          ],
          [
            { text: "🛡 Policy Vault", callback_data: "vault" },
            { text: "❄️ ML-DSA-65 Freeze", callback_data: "pqfreeze" },
          ],
          [
            { text: "💱 Live Oracles", callback_data: "oracles" },
            { text: "🏦 Launch SEP-24", callback_data: "sep24" },
          ],
          [
            { text: "🌉 Bridge Quote", callback_data: "bridge 25" },
            { text: "👛 New Testnet Wallet", callback_data: "wallet new" },
          ],
        ],
      };
    }

    // 2. /wallet [new | G... | fund G...]
    if (cmd === "wallet" || cmd === "fund") {
      if (cmd === "fund" && args[0]?.startsWith("G")) {
        const ok = await fundTestnetAccount(args[0]);
        const bal = await getAccountBalances(args[0]);
        return {
          text: [
            `💧 *Friendbot Top-Up:* ${ok ? "Funded ✓" : "Already funded / busy"}`,
            `Account: \`${args[0]}\``,
            `XLM Balance: *${bal.xlm.toFixed(2)} XLM*`,
          ].join("\n"),
          buttons: [[miniAppBtn("Open Wallet in Mini App", "/", baseUrl)]],
        };
      }

      if (args[0]?.startsWith("G")) {
        const bal = await getAccountBalances(args[0]);
        return {
          text: [
            `👛 *Stellar Testnet Wallet*`,
            `Address: \`${args[0]}\``,
            `Status: ${bal.funded ? "Active on Testnet ✓" : "Unfunded"}`,
            `XLM: *${bal.xlm.toFixed(2)} XLM* · USDC: *${bal.usdc.toFixed(2)} USDC*`,
          ].join("\n"),
          buttons: [
            [{ text: "💧 Fund via Friendbot", callback_data: `fund ${args[0]}` }],
            [miniAppBtn("🚀 Open Mini App", "/", baseUrl)],
          ],
        };
      }

      // Create & fund a fresh Testnet wallet
      const w = await createWalletDemo();
      return {
        text: [
          `👛 *Fresh Stellar Testnet Wallet Funded via Friendbot!*`,
          ``,
          `Public Key: \`${w.publicKey}\``,
          `XLM Balance: *${w.xlm.toFixed(2)} XLM*`,
          ``,
          `Tap *Open Mini App* to sign live Soroban txs with your built-in Testnet Signer.`,
        ].join("\n"),
        buttons: [
          [{ text: "🔄 Refresh Balance", callback_data: `wallet ${w.publicKey}` }],
          [miniAppBtn("🚀 Open ngPAY Mini App", "/", baseUrl)],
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
          `🛡 *ngpay_oracle_guard · Live Reflector SEP-40 Feeds*`,
          ``,
          `• *USD / NGN:* ${formatNgn(o.fx.ngnPerUsd)} (${o.fx.source})`,
          `• *EUR / USD:* ${formatUsd(o.fx.eurUsd, 4)} (On-chain Guard Spread: ${eurSpread} bps ✓)`,
          `• *GBP / USD:* ${formatUsd(o.fx.gbpUsd, 4)}`,
          `• *XLM / USD:* ${formatUsd(o.crypto.xlmUsd, 4)} (On-chain Guard Spread: ${xlmSpread} bps ✓)`,
          `• *BTC / USD:* ${formatUsd(o.crypto.btcUsd, 0)} · *ETH:* ${formatUsd(o.crypto.ethUsd, 0)}`,
          ``,
          `💱 *Guarded Conversion Quote:*`,
          `${formatNgn(validNgn)} ≈ *${formatUsd(usdEq)} USDC* ≈ *${xlmEq.toFixed(1)} XLM*`,
        ].join("\n"),
        buttons: [
          [
            { text: "Quote ₦100,000", callback_data: "quote 100000" },
            { text: "Quote ₦500,000", callback_data: "quote 500000" },
          ],
          [
            miniAppBtn("Open Rails & Oracles", "/rails", baseUrl),
            {
              text: "Explorer ↗",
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
            `🔗 *CAP-84 W... Payment Link #${l.id}*`,
            `Title: *${l.title}*`,
            `Funded: *${fromStroops(String(l.funded_amount)).toFixed(1)} / ${fromStroops(String(l.target_amount)).toFixed(1)} XLM* (${l.contributions} deposits)`,
            `Split: ${Number(l.split_wallet_bps) / 100}% Wallet / ${Number(l.split_yield_bps) / 100}% Yield / ${Number(l.split_spend_bps) / 100}% Spend`,
            `W... Address: \`${res.muxedAddress}\``,
          ].join("\n"),
          buttons: [
            [
              miniAppBtn(`💳 Open Checkout #${l.id}`, `/pay/${l.id}`, baseUrl),
              { text: "⚡ Pay 15 XLM (Testnet)", callback_data: `pay ${l.id} 15` },
            ],
          ],
        };
      }

      const state = await getRouterState();
      const lines = state.links.slice(0, 5).map((rawLink) => {
        const l = rawLink as Record<string, unknown>;
        return `• *#${l.id}* ${l.title} — ${fromStroops(String(l.funded_amount)).toFixed(1)} XLM (${Number(l.split_wallet_bps) / 100}/${Number(l.split_yield_bps) / 100}/${Number(l.split_spend_bps) / 100}%)`;
      });

      return {
        text: [
          `🔗 *CAP-84 W... Muxed Payment Links*`,
          `Total Links: *${state.stats.total_links}* · Deposits: *${state.stats.total_deposits}* · Volume: *${fromStroops(state.stats.total_volume).toFixed(1)} XLM*`,
          ``,
          ...(lines.length ? lines : ["No links registered yet."]),
          ``,
          `Use \`/link 1001\`, \`/pay 1001 15\`, or \`/split 25\` to execute live on Stellar Testnet.`,
        ].join("\n"),
        buttons: [
          [
            { text: "⚡ Run Live Split (25 XLM)", callback_data: "split 25" },
            { text: "🔍 Inspect #1001", callback_data: "link 1001" },
          ],
          [miniAppBtn("Open W... Links in Mini App", "/links", baseUrl)],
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
            `🧩 *Decoded CAP-84 W... Address*`,
            `Contract: \`${dec.contractId}\``,
            `Muxed Link ID: *#${dec.muxedId}*`,
          ].join("\n"),
          buttons: [
            [miniAppBtn(`Open Link #${dec.muxedId}`, `/pay/${dec.muxedId}`, baseUrl)],
          ],
        };
      }
      const enc = encodeOrDecodeMuxed("encode", { muxedId: target });
      return {
        text: [
          `🧩 *Encoded CAP-84 W... Muxed Contract Address*`,
          `Contract: \`${enc.contractId}\``,
          `Muxed ID: *#${enc.muxedId}*`,
          `W... Address: \`${enc.wAddress}\``,
        ].join("\n"),
        buttons: [
          [miniAppBtn("Open Workbench in Mini App", "/links", baseUrl)],
        ],
      };
    }

    // 6. /split [amountXlm]
    if (cmd === "split" || cmd === "newlink") {
      const amount = Math.min(200, Math.max(1, Number(args[0] || 25)));
      const res = await runRouterDemoSplit({
        title: "Telegram CAP-84 Auto-Split",
        mode: "FreelancerInvoice",
        depositXlm: amount,
        splitWalletBps: 5000,
        splitYieldBps: 3000,
        splitSpendBps: 2000,
      });
      const split = res.split as Record<string, string>;
      return {
        text: [
          `✅ *Live CAP-84 W... Atomic Split Confirmed on Stellar Testnet!*`,
          ``,
          `Link ID: *#${res.linkId}*`,
          `W... Address: \`${res.muxedAddress}\``,
          `Split (${amount} XLM): *${fromStroops(split.to_wallet || "0").toFixed(2)} Wallet* · *${fromStroops(split.to_yield || "0").toFixed(2)} Yield* · *${fromStroops(split.to_spend || "0").toFixed(2)} Spend*`,
          `Register Tx: \`${shortenStellar(res.registerTx.hash, 6)}\``,
          `Deposit Tx: \`${shortenStellar(res.depositMuxedTx.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            { text: "Tx 1 (Register) ↗", url: res.registerTx.explorerUrl },
            { text: "Tx 2 (W... Split) ↗", url: res.depositMuxedTx.explorerUrl },
          ],
          [miniAppBtn(`💳 Open Checkout #${res.linkId}`, `/pay/${res.linkId}`, baseUrl)],
        ],
      };
    }

    // 7. /pay <linkId> [amountXlm]
    if (cmd === "pay") {
      const linkId = args[0] || "1001";
      const amount = Math.min(200, Math.max(1, Number(args[1] || 15)));
      const res = await runRouterDemoPayExistingLink({
        linkId,
        amountXlm: amount,
      });
      const split = res.split as Record<string, string>;
      return {
        text: [
          `✅ *Paid Link #${res.linkId} via CAP-84 W... Address!*`,
          `Amount: *${amount} XLM*`,
          `Split: *${fromStroops(split.to_wallet || "0").toFixed(2)} Wallet* · *${fromStroops(split.to_yield || "0").toFixed(2)} Yield* · *${fromStroops(split.to_spend || "0").toFixed(2)} Spend*`,
          `Tx: \`${shortenStellar(res.tx.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            { text: "View on Stellar Expert ↗", url: res.tx.explorerUrl },
            miniAppBtn(`Open /pay/${res.linkId}`, `/pay/${res.linkId}`, baseUrl),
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
            `🛡 *Delegated Policy Vault (` + shortenStellar(state.vaultContractId || "", 5) + `)*`,
            `No policy found for (${shortenStellar(sponsor, 4)}, ${shortenStellar(beneficiary, 4)}).`,
            `Run \`/pqfreeze\` to deploy a live Delegated Vault + real FIPS 204 ML-DSA-65 Freeze on Testnet!`,
          ].join("\n"),
          buttons: [
            [{ text: "❄️ Run Live ML-DSA-65 Lifecycle", callback_data: "pqfreeze" }],
            [miniAppBtn("Open Policy Vault", "/vault", baseUrl)],
          ],
        };
      }

      return {
        text: [
          `🛡 *Delegated Policy Vault · Live On-Chain State*`,
          `Sponsor: \`${shortenStellar(sponsor, 5)}\` → Beneficiary: \`${shortenStellar(beneficiary, 5)}\``,
          `Balance: *${fromStroops(String(p.balance)).toFixed(2)} XLM*`,
          `Rolling Window: *${fromStroops(String(p.window_spent)).toFixed(1)} / ${fromStroops(String(p.max_per_period)).toFixed(1)} XLM*`,
          `Status: *${p.frozen ? "❄️ FROZEN" : "✅ ACTIVE"}* · CAP-87 ML-DSA-65 Guardian: *${state.hasPqGuardian ? "BOUND ✓" : "NOT SET"}*`,
        ].join("\n"),
        buttons: [
          [{ text: "❄️ Execute Real ML-DSA-65 Freeze Demo", callback_data: "pqfreeze" }],
          [miniAppBtn("Manage Vault in Mini App", "/vault", baseUrl)],
        ],
      };
    }

    // 9. /pqfreeze or /vaultdemo (REAL 4-tx Delegated Vault + FIPS 204 ML-DSA-65 Freeze!)
    if (cmd === "pqfreeze" || cmd === "vaultdemo") {
      const res = await runVaultDemoLifecycle({
        fundXlm: 100,
        weeklyCapXlm: 50,
        spendXlm: 20,
      });
      return {
        text: [
          `❄️ *4-Tx Delegated Vault + REAL CAP-87 ML-DSA-65 Freeze Confirmed!*`,
          ``,
          `• *Algorithm:* ${res.pqProof.algorithm} (ctx: \`${res.pqProof.context}\`)`,
          `• *Verified On-Chain:* ${res.pqProof.publicKeyBytes}B pubkey · ${res.pqProof.signatureBytes}B signature`,
          `1. create_allowance: \`${shortenStellar(res.txs.createAllowance.hash, 6)}\``,
          `2. spend_allowance: \`${shortenStellar(res.txs.spendAllowance.hash, 6)}\``,
          `3. set_pq_guardian: \`${shortenStellar(res.txs.setPqGuardian.hash, 6)}\``,
          `4. pq_emergency_freeze: \`${shortenStellar(res.txs.pqEmergencyFreeze.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            { text: "PQ Freeze Tx ↗", url: res.txs.pqEmergencyFreeze.explorerUrl },
            { text: "Allowance Tx ↗", url: res.txs.createAllowance.explorerUrl },
          ],
          [miniAppBtn("Inspect Vault in Mini App", "/vault", baseUrl)],
        ],
      };
    }

    // 10. /sep24, /deposit [asset], /withdraw [asset]
    if (cmd === "sep24" || cmd === "deposit" || cmd === "withdraw") {
      if (cmd === "deposit" || cmd === "withdraw") {
        const asset = (args[0] || "SRT").toUpperCase();
        const session = await startDemoSep24Session({
          kind: cmd,
          assetCode: asset,
        });
        return {
          text: [
            `🏦 *Live SEP-10 Authenticated & SEP-24 ${cmd.toUpperCase()} Ready!*`,
            `Anchor: \`${session.domain}\` · Asset: *${session.assetCode}*`,
            `Tx ID: \`${session.transactionId}\``,
            `Tap below to open the anchor's real interactive KYC/ramp flow:`,
          ].join("\n"),
          buttons: [
            [{ text: `🌐 Open ${session.domain} ${cmd.toUpperCase()} ↗`, url: session.interactiveUrl }],
            [miniAppBtn("Open Rails in Mini App", "/rails", baseUrl)],
          ],
        };
      }

      const snap = await getSep24Snapshot();
      const assets = Object.keys(snap.anchor.depositAssets).join(", ") || "SRT, USDC, native";
      return {
        text: [
          `🏦 *SEP-1 / SEP-24 Interactive Anchors*`,
          `Live Testnet Anchor: \`${snap.anchor.domain}\` (${snap.anchor.live ? "ONLINE ✓" : "OFFLINE"})`,
          `Assets: *${assets}*`,
          `Mainnet Africa Corridors: LinkIO (NGNC), Yellow Card, MoneyGram Access`,
          ``,
          `Tap below to authenticate via SEP-10 and open a live interactive ramp session:`,
        ].join("\n"),
        buttons: [
          [
            { text: "⬇️ Deposit SRT (Live)", callback_data: "deposit SRT" },
            { text: "⬆️ Withdraw SRT (Live)", callback_data: "withdraw SRT" },
          ],
          [miniAppBtn("Open Rails in Mini App", "/rails", baseUrl)],
        ],
      };
    }

    // 11. /bridge [usdAmount] or /cctp <domain> <txHash>
    if (cmd === "bridge" || cmd === "cctp") {
      if (cmd === "cctp" && args[1]) {
        const dom = Number(args[0] || 0);
        const res = await lookupCctpAttestation(dom, args[1]);
        return {
          text: [
            `🔵 *Circle CCTP v2 Iris Attestation Check (Domain ${dom})*`,
            `HTTP Status: ${res.status}`,
            `\`${JSON.stringify(res.data).slice(0, 260)}\``,
          ].join("\n"),
          buttons: [[miniAppBtn("Open Rails in Mini App", "/rails", baseUrl)]],
        };
      }

      const snap = await getBridgeSnapshot();
      const usd = Number(args[0] || 25);
      let quoteLine = `Live NEAR Intents origins: *${snap.nearIntents.origins.length}* tokens → Stellar USDC/XLM`;

      const origin = snap.nearIntents.origins[0];
      const dest =
        snap.nearIntents.stellarDestinations.find(
          (d) => d.symbol.toUpperCase() === "USDC"
        ) || snap.nearIntents.stellarDestinations[0];

      if (origin && dest) {
        try {
          const q = await quoteAnyChainToStellar({
            originAsset: origin.assetId,
            destinationAsset: dest.assetId,
            destinationDecimals: dest.decimals,
            exactOutAmount: usd > 0 ? usd : 25,
            recipientStellarAddress: DEFAULT_SPONSOR,
            refundAddress: "0x000000000000000000000000000000000000dEaD",
            dry: true,
          });
          const qObj = (q.quote || q) as {
            amountInFormatted?: string;
            amountOutFormatted?: string;
            timeEstimate?: number;
          };
          if (qObj.amountInFormatted) {
            quoteLine = `💱 *Live Quote (${origin.chainLabel} ${origin.symbol} → Stellar ${dest.symbol}):*\nSend *${qObj.amountInFormatted}* → Receive *${qObj.amountOutFormatted}* (~${qObj.timeEstimate || 15}s)`;
          }
        } catch {
          // keep summary line
        }
      }

      return {
        text: [
          `🌉 *Cross-Chain Liquidity → Stellar*`,
          ``,
          `🔵 *Circle CCTP v2 (Stellar Domain ${snap.cctp.stellarDomain}):*`,
          `TokenMessenger: \`${shortenStellar(snap.cctp.tokenMessengerMinter, 6)}\``,
          `CctpForwarder: \`${shortenStellar(snap.cctp.cctpForwarder, 6)}\``,
          ``,
          quoteLine,
        ].join("\n"),
        buttons: [
          [
            { text: "Quote $50 → Stellar", callback_data: "bridge 50" },
            { text: "Quote $250 → Stellar", callback_data: "bridge 250" },
          ],
          [miniAppBtn("Open Bridge & CCTP in Mini App", "/rails", baseUrl)],
        ],
      };
    }

    return {
      text: `Unknown command \`/${cmd}\`. Send \`/start\` to open the ngPAY Orbit menu.`,
      buttons: [[{ text: "🪐 Open Main Menu", callback_data: "start" }]],
    };
  } catch (err) {
    return {
      text: `⚠️ Action failed: ${err instanceof Error ? err.message : "Unknown error"}`,
      buttons: [[{ text: "🪐 Main Menu", callback_data: "start" }]],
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
