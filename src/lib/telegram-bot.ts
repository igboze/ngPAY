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
import { bpsPlain, formatNgn, formatUsd, fromStroops, shortenStellar, xlmFiatEquivalent } from "./format";
import { humanizeError } from "./human-error";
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
  { command: "start", description: "Get paid, pay someone, check my money" },
  { command: "help", description: "How ngPAY Orbit works, with examples" },
  { command: "wallet", description: "My money — balance in $ / ₦ / XLM (Testnet)" },
  { command: "links", description: "Payment links — get paid and auto-split" },
  { command: "pay", description: "Pay a payment link (asks to confirm first)" },
  { command: "quote", description: "Convert Naira to dollars (e.g. /quote 50000)" },
  { command: "vault", description: "Family / team budget with a weekly limit" },
  { command: "advanced", description: "Network stats and protocol tests (advanced)" },
];

const DEFAULT_SPONSOR =
  "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ";
const DEFAULT_BENEFICIARY =
  "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT";

/**
 * Best-effort per-Telegram-user memory (wallet address only, never keys).
 * NOTE: in-process map — resets when the worker restarts. Durable per-user
 * storage is an owner/architecture decision (zero-database invariant in
 * AGENTS.md); see PR notes. Custody is unchanged: demo wallets are
 * Testnet-only and created by the existing demo flow.
 */
const rememberedWallets = new Map<string, string>();

function suggestCommand(cmd: string): string | null {
  const known = ["start","help","wallet","links","pay","quote","vault","advanced","link"];
  let best: string | null = null; let bestScore = 3;
  for (const k of known) {
    const dp = Array.from({length: cmd.length+1},(_,i)=>i);
    for (let j=1;j<=k.length;j++){ let prev=dp[0]; dp[0]=j;
      for (let i=1;i<=cmd.length;i++){ const tmp=dp[i];
        dp[i]=Math.min(dp[i]+1, dp[i-1]+1, prev+(cmd[i-1]===k[j-1]?0:1)); prev=tmp; } }
    if (dp[cmd.length] < bestScore) { bestScore = dp[cmd.length]; best = k; }
  }
  return best;
}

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
 * Follows BRAND.md voice: plain English first, protocol second, no emoji UI icons,
 * explicit Live on Stellar Testnet vs. Mainnet Adapter labels.
 */
export async function handleTelegramInput(params: {
  input: string;
  baseUrl?: string;
  userId?: string;
}): Promise<TelegramReply> {
  const baseUrl = getAppBaseUrl(params.baseUrl);
  const raw = params.input.trim();
  const normalized = raw.replace(/^\/+/, "").trim();
  const parts = normalized.split(/\s+/);
  const cmd = (parts[0] || "start").toLowerCase().split("@")[0];
  const args = parts.slice(1);

  try {
    if (cmd === "start" || cmd === "menu") {
      const remembered = params.userId ? rememberedWallets.get(params.userId) : undefined;
      return {
        text: [
          `*ngPAY Orbit — Money that routes itself.*`,
          `One link. Every destination. Same features on Web and Telegram.`,
          ``,
          `*Testnet demo — no real funds move.* Balances here are test money.`,
          ``,
          `What would you like to do?`,
          remembered ? `Your Testnet wallet: \`${shortenStellar(remembered, 6)}\` — tap *My money* for your balance.` : `New here? Tap *My money* to start a free Testnet wallet (about 30 seconds, no sign-up).`,
          ``,
          `Stay safe: we will *never* ask for your seed phrase or private key.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Get paid — payment links", callback_data: "links" },
            { text: "Pay someone", callback_data: "payhelp" },
          ],
          [
            { text: "My money", callback_data: "wallet" },
            { text: "Family budget", callback_data: "vault" },
          ],
          [
            { text: "Convert Naira", callback_data: "quote 50000" },
            { text: "Help", callback_data: "help" },
          ],
          [miniAppBtn("Open ngPAY Orbit Mini App", "/", baseUrl)],
        ],
      };
    }

    if (cmd === "help") {
      return {
        text: [
          `*How ngPAY Orbit works*`,
          ``,
          `1. *Get paid:* share one payment link. When someone pays, it splits automatically — wallet (spendable), savings, spend. Try \`/links\`.`,
          `2. *Pay someone:* \`/pay 1001 15\` pays link #1001. We always ask you to confirm the $ / ₦ total first.`,
          `3. *My money:* \`/wallet\` shows your balance in dollars, Naira, and XLM.`,
          `4. *Convert:* \`/quote 50000\` converts ₦50,000 at the safety-checked rate.`,
          `5. *Family budget:* \`/vault\` — weekly spending limit you can pause instantly.`,
          ``,
          `This is a Stellar Testnet demo: no real funds move. We will never ask for your seed phrase.`,
        ].join("\n"),
        buttons: [
          [{ text: "Back to menu", callback_data: "start" }],
          [miniAppBtn("Open ngPAY Orbit Mini App", "/", baseUrl)],
        ],
      };
    }

    if (cmd === "payhelp") {
      return {
        text: [
          `*Pay someone*`,
          `Send \`/pay <link number> <amount in XLM>\` — for example \`/pay 1001 15\`.`,
          `We will show the dollar and Naira total and ask you to confirm before anything moves.`,
          `Or open the checkout link the sender gave you in the Mini App.`,
        ].join("\n"),
        buttons: [
          [{ text: "See payment links", callback_data: "links" }],
          [{ text: "Back to menu", callback_data: "start" }],
        ],
      };
    }

    if (cmd === "advanced" || cmd === "status") {
      const [health, oracles, router] = await Promise.all([
        getOrbitHealth(), getOracleSnapshot(), getRouterState(),
      ]);
      const ledgerStr = health.latestLedger
        ? `Ledger #${health.latestLedger.sequence.toLocaleString()} (Protocol ${health.latestLedger.protocolVersion})`
        : "Stellar Testnet";
      const spread = oracles.guardedOnChain.xlmGuard?.spread_bps;
      return {
        text: [
          `*Advanced — network and protocol (Stellar Testnet)*`,
          `Network: ${ledgerStr}`,
          `Rate safety check: ${formatNgn(oracles.fx.ngnPerUsd)} / $1 · XLM ${formatUsd((oracles.crypto.xlmUsd ?? 0), 4)} (${bpsPlain(spread)})`,
          `Payment links: ${router.stats.total_links} active · ${router.stats.total_deposits} splits settled · ${fromStroops(router.stats.total_volume).toFixed(1)} XLM routed (${xlmFiatEquivalent(fromStroops(router.stats.total_volume), (oracles.crypto.xlmUsd ?? 0), oracles.fx.ngnPerUsd)})`,
          ``,
          `Protocol tests below move Testnet test money only.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Test auto-split", callback_data: "split 25" },
            { text: "Emergency lock test", callback_data: "pqfreeze" },
          ],
          [
            { text: "Cash in/out test (SEP-24)", callback_data: "sep24" },
            { text: "Cross-chain quote (adapter)", callback_data: "bridge 25" },
          ],
          [
            { text: "Rate details", callback_data: "oracles" },
            { text: "Back to menu", callback_data: "start" },
          ],
        ],
      };
    }

    if (cmd === "wallet" || cmd === "fund") {
      if (cmd === "fund" && args[0]?.startsWith("G")) {
        const ok = await fundTestnetAccount(args[0]);
        const bal = await getAccountBalances(args[0]);
        return {
          text: [
            `*Stellar Testnet Top-Up:* ${ok ? "Funded" : "Already funded or busy"}`,
            `Account: \`${args[0]}\``,
            `Balance: *${bal.xlm.toFixed(2)} XLM* (Testnet test money)`,
          ].join("\n"),
          buttons: [[miniAppBtn("Open ngPAY Orbit", "/", baseUrl)]],
        };
      }

      const rememberedAddr =
        params.userId && args[0] !== "new"
          ? rememberedWallets.get(params.userId)
          : undefined;
      const lookupAddr = args[0]?.startsWith("G") ? args[0] : rememberedAddr;
      if (lookupAddr) {
        if (params.userId) rememberedWallets.set(params.userId, lookupAddr);
        const [bal, o] = await Promise.all([
          getAccountBalances(lookupAddr), getOracleSnapshot(),
        ]);
        return {
          text: [
            `*My money (Stellar Testnet demo)*`,
            `Balance: *${formatUsd(bal.xlm * (o.crypto.xlmUsd ?? 0))} · ${formatNgn(bal.xlm * (o.crypto.xlmUsd ?? 0) * o.fx.ngnPerUsd)}* (${bal.xlm.toFixed(2)} XLM test money)`,
            `USDC: *${formatUsd(bal.usdc)}* (${bal.usdc.toFixed(2)} USDC)`,
            `Wallet: \`${lookupAddr}\``,
            bal.funded ? `Status: active on Testnet.` : `Status: not funded yet — tap below for free Testnet XLM.`,
          ].join("\n"),
          buttons: [
            [{ text: "Add free Testnet XLM", callback_data: `fund ${lookupAddr}` }],
            [miniAppBtn("Open Mini App", "/", baseUrl)],
          ],
        };
      }

      const w = await createWalletDemo();
      if (params.userId) rememberedWallets.set(params.userId, w.publicKey);
      const o = await getOracleSnapshot();
      return {
        text: [
          `*Your free Testnet wallet is ready*`,
          ``,
          `Balance: *${formatUsd(w.xlm * (o.crypto.xlmUsd ?? 0))} · ${formatNgn(w.xlm * (o.crypto.xlmUsd ?? 0) * o.fx.ngnPerUsd)}* (${w.xlm.toFixed(2)} XLM test money — no real value)`,
          `Wallet: \`${w.publicKey}\``,
          ``,
          `We will remember this wallet for you here. It is a demo wallet for test money only — never send real funds to it, and never share a seed phrase with anyone.`,
          `Next: tap *Get paid* to share a payment link, or open the Mini App.`,
        ].join("\n"),
        buttons: [
          [{ text: "Refresh Balance", callback_data: `wallet ${w.publicKey}` }],
          [miniAppBtn("Open ngPAY Orbit Mini App", "/", baseUrl)],
        ],
      };
    }

    if (cmd === "oracles" || cmd === "quote") {
      const o = await getOracleSnapshot();
      const ngnAmt = Number(args[0] || 50000);
      const validNgn = Number.isFinite(ngnAmt) && ngnAmt > 0 ? ngnAmt : 50000;
      const usdEq = validNgn / o.fx.ngnPerUsd;
      const xlmEq = (o.crypto.xlmUsd ?? 0) ? usdEq / (o.crypto.xlmUsd ?? 0) : 0;

      const xlmSpread = o.guardedOnChain.xlmGuard?.spread_bps ?? 0;
      const eurSpread = o.guardedOnChain.eurGuard?.spread_bps ?? 0;

      return {
        text: [
          `*Exchange rates — live on Stellar Testnet*`,
          `Live USD/NGN with a safety check: two price feeds must agree, or it pauses instead of guessing.`,
          ``,
          `- USD / NGN: *${formatNgn(o.fx.ngnPerUsd)}*`,
          `- EUR / USD: *${formatUsd(o.fx.eurUsd, 4)}* (${bpsPlain(eurSpread)})`,
          `- GBP / USD: *${formatUsd(o.fx.gbpUsd, 4)}*`,
          `- XLM / USD: *${formatUsd((o.crypto.xlmUsd ?? 0), 4)}* (${bpsPlain(xlmSpread)})`,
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

    if (cmd === "links" || cmd === "link") {
      if (cmd === "link" && args[0]) {
        const res = await getRouterLinkById(args[0]);
        const l = res.link as Record<string, unknown>;
        return {
          text: [
            `*Orbit Link #${l.id} — ${l.title}*`,
            `Received: *${fromStroops(String(l.funded_amount)).toFixed(1)} / ${fromStroops(String(l.target_amount)).toFixed(1)} XLM* (${l.contributions} payments)`,
            `Split: *${Number(l.split_wallet_bps) / 100} WALLET · ${Number(l.split_yield_bps) / 100} SAVINGS · ${Number(l.split_spend_bps) / 100} SPEND*`,
            `W... Address: \`${res.muxedAddress}\``,
          ].join("\n"),
          buttons: [
            [
              miniAppBtn(`Open Checkout #${l.id}`, `/pay/${l.id}`, baseUrl),
              { text: "Pay this link", callback_data: `pay ${l.id} 15` },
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
          `Tap a link below, or send \`/pay 1001 15\` — we ask you to confirm the $ / ₦ total first.`,
        ].join("\n"),
        buttons: [
          [
            { text: "See how splitting works (test)", callback_data: "split 25" },
            { text: "Inspect Link #1001", callback_data: "link 1001" },
          ],
          [miniAppBtn("Open Orbit Links", "/links", baseUrl)],
        ],
      };
    }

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

    if (cmd === "split" || cmd === "newlink") {
      const amount = Math.min(200, Math.max(1, Number(args[0] || 25)));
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
          `Don't trust the screenshot. Check the ledger.`,
          ``,
          `Payment: *${amount} XLM* (Testnet test money)`,
          `Split: *${fromStroops(split.to_wallet || "0").toFixed(2)} WALLET · ${fromStroops(split.to_yield || "0").toFixed(2)} SAVINGS · ${fromStroops(split.to_spend || "0").toFixed(2)} SPEND*`,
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

    if (cmd === "pay" || cmd === "payconfirm") {
      const linkId = args[0] || "1001";
      const amount = Math.min(200, Math.max(1, Number(args[1] || 15)));
      const o = await getOracleSnapshot();
      const fiat = xlmFiatEquivalent(amount, (o.crypto.xlmUsd ?? 0), o.fx.ngnPerUsd);
      if (cmd === "pay") {
        let title = `Orbit Link #${linkId}`;
        try {
          const res = await getRouterLinkById(linkId);
          const l = res.link as Record<string, unknown>;
          if (l?.title) title = `${l.title} (link #${linkId})`;
        } catch { /* confirmation still shows id; execution will human-error */ }
        return {
          text: [
            `*Confirm payment (Stellar Testnet demo)*`,
            ``,
            `Pay *${fiat}* (${amount} XLM test money) to *${title}*?`,
            `Fee: *$0.00* · Total: *${fiat}*`,
            `It splits automatically: wallet (spendable) · savings · spend.`,
            ``,
            `Nothing moves until you tap Confirm.`,
          ].join("\n"),
          buttons: [
            [
              { text: "Confirm payment", callback_data: `payconfirm ${linkId} ${amount}` },
              { text: "Cancel", callback_data: "start" },
            ],
          ],
        };
      }
      const res = await runRouterDemoPayExistingLink({ linkId, amountXlm: amount });
      const split = res.split as Record<string, string>;
      return {
        text: [
          `*Paid — receipt (Stellar Testnet)*`,
          `Amount: *${fiat}* (${amount} XLM test money) to Orbit Link #${res.linkId}`,
          `Split: *${fromStroops(split.to_wallet || "0").toFixed(2)} WALLET · ${fromStroops(split.to_savings || split.to_yield || "0").toFixed(2)} SAVINGS · ${fromStroops(split.to_spend || "0").toFixed(2)} SPEND* (XLM)`,
          `Receipt: \`${shortenStellar(res.tx.hash, 6)}\``,
          `Don't trust the screenshot. Check the ledger.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Check ledger", url: res.tx.explorerUrl },
            miniAppBtn(`Open checkout #${res.linkId}`, `/pay/${res.linkId}`, baseUrl),
          ],
          [{ text: "Back to menu", callback_data: "start" }],
        ],
      };
    }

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
            `*Family budget (Stellar Testnet)*`,
            `No budget found for (${shortenStellar(sponsor, 4)}, ${shortenStellar(beneficiary, 4)}).`,
            `Set a family or team budget in the Mini App — weekly limit, approved merchants, pause any time.`,
          ].join("\n"),
          buttons: [
            [{ text: "Set a budget in Mini App", callback_data: "vault" }],
            [miniAppBtn("Open Orbit Vault", "/vault", baseUrl)],
          ],
        };
      }

      return {
        text: [
          `*Family budget — active (Stellar Testnet)*`,
          `Balance: *${fromStroops(String(p.balance)).toFixed(2)} XLM*`,
          `Period Spend: *${fromStroops(String(p.window_spent)).toFixed(1)} / ${fromStroops(String(p.max_per_period)).toFixed(1)} XLM*`,
          `Status: *${p.frozen ? "FROZEN" : "ACTIVE"}* · Emergency backup lock: *${state.hasPqGuardian ? "ON" : "OFF"}*`,
        ].join("\n"),
        buttons: [
          [miniAppBtn("Manage budget in Mini App", "/vault", baseUrl)],
          [{ text: "Advanced tests", callback_data: "advanced" }],
        ],
      };
    }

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

    if (cmd === "sep24" || cmd === "deposit" || cmd === "withdraw") {
      if (cmd === "deposit" || cmd === "withdraw") {
        const asset = (args[0] || "SRT").toUpperCase();
        const session = await startDemoSep24Session({
          kind: cmd,
          assetCode: asset,
        });
        return {
          text: [
            `*Testnet SEP-24 ${cmd.toUpperCase()} Ready (${session.assetCode})*`,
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
          `Launch a live Testnet deposit or withdrawal session below:`,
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

      const snap = await getBridgeSnapshot();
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
            recipientStellarAddress: DEFAULT_SPONSOR,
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
          ``,
          quoteLine,
          ``,
          `Circle CCTP v2 Stellar Domain ${snap.cctp.stellarDomain} sandbox attestation lookup is available via \`/cctp <domain> <txHash>\`.`,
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

    const suggestion = suggestCommand(cmd);
    return {
      text: suggestion
        ? `I don't know \`/${cmd}\` — did you mean \`/${suggestion}\`? Or tap a button below.`
        : `I don't know \`/${cmd}\`. Tap *Help* for examples, or open the menu.`,
      buttons: [
        suggestion ? [{ text: `/${suggestion}`, callback_data: suggestion }] : [],
        [
          { text: "Menu", callback_data: "start" },
          { text: "Help", callback_data: "help" },
        ],
      ].filter((row) => row.length > 0),
    };
  } catch (err) {
    return {
            text: humanizeError(err),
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
