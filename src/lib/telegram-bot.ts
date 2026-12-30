import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  createPajStellarOfframpOrder,
  createPajStellarOnrampOrder,
  encodeOrDecodeMuxed,
  fundTestnetAccount,
  getAccountBalances,
  getBridgeSnapshot,
  getOracleSnapshot,
  getOrbitHealth,
  getPajSnapshot,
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
  u64ScVal,
} from "./soroban-client";
import { encodeMuxedContractAddress, muxedContractToScVal } from "./muxed";
import { launchSep24WithKeypair } from "./sep24";
import { getOrProvisionTelegramWallet } from "./telegram-wallet";
import {
  formatFiatFirstFromXlm,
  formatNgn,
  formatSpreadPercent,
  formatUsd,
  fromStroops,
  shortenStellar,
  toStroops,
} from "./format";
import { formatHumanErrorForBot } from "./human-errors";
import {
  STELLAR_CONFIG,
  stellarExpertAccountUrl,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
  validateStellarAddress,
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

export type BotCurrency = "USD" | "NGN";

interface UserBotMemory {
  currency: BotCurrency;
  walletAddress?: string;
  recentLinkIds: string[];
  lastVaultBeneficiary?: string;
  seenBefore: boolean;
  wizard?:
    | {
        kind: "create_link";
        step: "purpose" | "split" | "custom_split" | "target" | "confirm";
        mode: "FreelancerInvoice" | "PayForMe" | "GroupPool";
        walletPct: number;
        savingsPct: number;
        spendPct: number;
        title: string;
        targetUsd: number;
      }
    | {
        kind: "create_budget";
        step: "cap" | "recipient" | "confirm";
        weeklyCapUsd: number;
        depositUsd: number;
        beneficiary: string;
      };
}

/**
 * In-process per-user session preferences & recent memory.
 * Note: Core wallet identity is deterministically derived from `userId` and links
 * live on-chain, so returning users ALWAYS keep the exact same wallet & links
 * even across serverless cold starts.
 */
const userMemoryStore = new Map<string, UserBotMemory>();

function getUserMemory(userId: string): UserBotMemory {
  let mem = userMemoryStore.get(userId);
  if (!mem) {
    mem = { currency: "USD", recentLinkIds: [], seenBefore: false };
    userMemoryStore.set(userId, mem);
  }
  return mem;
}

export const TELEGRAM_COMMANDS = [
  { command: "start", description: "Open ngPAY Orbit home menu" },
  { command: "newlink", description: "Get paid — create a payment link" },
  { command: "pay", description: "Pay someone (e.g. /pay 1001 $5)" },
  { command: "wallet", description: "My money — balance & my links" },
  { command: "budget", description: "Family & team weekly budgets" },
  { command: "ngn", description: "Nigeria NGN on/off-ramp (Paj Cash v2)" },
  { command: "rates", description: "Check protected USD/NGN exchange rates" },
  { command: "cashout", description: "Cash-in / cash-out partners" },
  { command: "help", description: "Examples & safety guide" },
  { command: "advanced", description: "Ledger proof, W... tools & protocol tests" },
];

const ALL_KNOWN_COMMANDS = [
  "start",
  "menu",
  "help",
  "wallet",
  "fund",
  "newlink",
  "newbudget",
  "links",
  "link",
  "pay",
  "budget",
  "vault",
  "rates",
  "quote",
  "ngn",
  "onramp",
  "offramp",
  "cashout",
  "currency",
  "advanced",
  "oracles",
  "muxed",
  "split",
  "pqfreeze",
  "sep24",
  "deposit",
  "withdraw",
  "bridge",
  "cctp",
];

const COMMAND_ALIASES: Record<string, string> = {
  bal: "wallet",
  balance: "wallet",
  money: "wallet",
  send: "pay",
  invoice: "newlink",
  create: "newlink",
  fx: "rates",
  convert: "quote",
  family: "budget",
  allowance: "budget",
  ramp: "ngn",
  paj: "ngn",
  naira: "ngn",
  bank: "ngn",
};

const EXAMPLE_SPONSOR =
  "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ";
const EXAMPLE_BENEFICIARY =
  "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT";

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

function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[a.length][b.length];
}

function suggestClosestCommand(unknownCmd: string): string {
  if (COMMAND_ALIASES[unknownCmd]) return COMMAND_ALIASES[unknownCmd];
  let best = "help";
  let bestDist = Infinity;
  for (const candidate of ALL_KNOWN_COMMANDS) {
    const d = levenshtein(unknownCmd, candidate);
    if (d < bestDist) {
      bestDist = d;
      best = candidate;
    }
  }
  return bestDist <= 3 ? best : "help";
}

function testnetLine(): string {
  // Bot payments execute via the server-held Testnet demo signer
  // (src/lib/telegram-wallet.ts): custodial for demo only, labelled here so
  // every bot surface carries the custody truth. See docs/threat-model.md.
  return STELLAR_CONFIG.isTestnet
    ? `_Testnet demo — server-held demo signer, no real funds move. Never send mainnet money here._`
    : `_Stellar Mainnet_`;
}

/**
 * Parses a user-entered payment amount in USD (`$5`, `5USD`), NGN (`₦5000`, `5000NGN`),
 * or XLM (`15`, `15XLM`) and returns the normalized XLM amount.
 */
function parseFlexibleAmountToXlm(
  rawArg: string | undefined,
  rates: { ngnPerUsd: number; xlmUsd: number },
  preferred: BotCurrency
): { xlm: number; label: string } {
  const token = (rawArg || "").trim();
  if (!token) {
    const defaultUsd = 2;
    return {
      xlm: Math.max(1, Number((defaultUsd / rates.xlmUsd).toFixed(2))),
      label: formatUsd(defaultUsd),
    };
  }
  const upper = token.toUpperCase();
  const num = Number(upper.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(num) || num <= 0) {
    const defaultUsd = 2;
    return {
      xlm: Math.max(1, Number((defaultUsd / rates.xlmUsd).toFixed(2))),
      label: formatUsd(defaultUsd),
    };
  }
  if (upper.includes("₦") || upper.includes("NGN")) {
    const usd = num / rates.ngnPerUsd;
    return {
      xlm: Math.min(500, Math.max(0.5, Number((usd / rates.xlmUsd).toFixed(2)))),
      label: formatNgn(num),
    };
  }
  if (upper.includes("$") || upper.includes("USD")) {
    return {
      xlm: Math.min(500, Math.max(0.5, Number((num / rates.xlmUsd).toFixed(2)))),
      label: formatUsd(num),
    };
  }
  if (upper.includes("XLM")) {
    return {
      xlm: Math.min(500, Math.max(0.5, Number(num.toFixed(2)))),
      label: `${num.toFixed(2)} XLM`,
    };
  }
  // Bare number: treat as XLM if <= 500 when explicit XLM syntax used, or USD/NGN if user typed fiat?
  // Keep numeric `/pay 1001 15` predictable as XLM while displaying fiat first so legacy scripts still work!
  const xlm = Math.min(500, Math.max(0.5, Number(num.toFixed(2))));
  const f = formatFiatFirstFromXlm(xlm, rates, preferred);
  return { xlm, label: f.primaryFiat };
}

/**
 * Unified command & callback dispatcher shared by BOTH:
 * 1. Live Telegram Bot Webhook (`POST /api/telegram/webhook`)
 * 2. Interactive Web Simulator on `/telegram`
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
  const mem = getUserMemory(effectiveUserId);

  const getRates = async () => {
    const o = await getOracleSnapshot();
    return {
      oracle: o,
      ngnPerUsd: o.fx.ngnPerUsd || 1400,
      xlmUsd: o.crypto.xlmUsd || 0.11,
    };
  };

  try {
    // 0. Cancel any pending confirmation or guided wizard cleanly
    if (cmd === "cancel" || cmd === "cancel_action") {
      mem.wizard = undefined;
      return {
        text: [
          `*Action cancelled — no funds moved.*`,
          `Choose what you want to do next:`,
        ].join("\n"),
        buttons: [
          [
            { text: "My money", callback_data: "wallet" },
            { text: "Home menu", callback_data: "start" },
          ],
        ],
      };
    }

    // Free-text handling when a guided in-chat wizard is awaiting user input
    if (
      mem.wizard &&
      !raw.startsWith("/") &&
      !cmd.startsWith("wiz_") &&
      !ALL_KNOWN_COMMANDS.includes(cmd) &&
      cmd !== "paymenu" &&
      cmd !== "confirm_pay" &&
      cmd !== "confirm_split" &&
      cmd !== "confirm_onramp" &&
      cmd !== "confirm_offramp"
    ) {
      if (mem.wizard.kind === "create_link" && mem.wizard.step === "custom_split") {
        const nums = raw
          .split(/[\s,\/-]+/)
          .map((x) => Number(x.replace("%", "")))
          .filter((n) => Number.isFinite(n));
        if (nums.length !== 3 || nums[0] + nums[1] + nums[2] !== 100 || nums.some((n) => n < 0)) {
          return {
            text: [
              `Those three percentages don't add up to 100%.`,
              `Reply with three numbers like \`70/20/10\` (Wallet / Savings / Spend), or pick a preset below:`,
            ].join("\n"),
            buttons: [
              [
                { text: "60 / 25 / 15", callback_data: "wiz_link_split 60 25 15" },
                { text: "50 / 30 / 20", callback_data: "wiz_link_split 50 30 20" },
              ],
              [{ text: "Cancel", callback_data: "cancel" }],
            ],
          };
        }
        mem.wizard.walletPct = nums[0];
        mem.wizard.savingsPct = nums[1];
        mem.wizard.spendPct = nums[2];
        mem.wizard.step = "target";
        return {
          text: [
            `*Step 3 of 3 — Set Target Amount*`,
            `Split set to *${nums[0]}% Wallet · ${nums[1]}% Savings · ${nums[2]}% Spend*.`,
            ``,
            `Pick a target amount below, or reply with a custom title & amount (e.g. \`Logo Design $150\`):`,
          ].join("\n"),
          buttons: [
            [
              { text: "$25 Target", callback_data: "wiz_link_amt 25" },
              { text: "$100 Target", callback_data: "wiz_link_amt 100" },
              { text: "$500 Target", callback_data: "wiz_link_amt 500" },
            ],
            [{ text: "Cancel", callback_data: "cancel" }],
          ],
        };
      }

      if (mem.wizard.kind === "create_link" && mem.wizard.step === "target") {
        const { ngnPerUsd, xlmUsd } = await getRates();
        const matchAmt = raw.match(/(\$|₦)?\s*([0-9]+(?:\.[0-9]+)?)\s*(USD|NGN)?/i);
        let targetUsd = 100;
        let customTitle = raw.trim();
        if (matchAmt) {
          const val = Number(matchAmt[2]);
          const isNgn =
            matchAmt[1] === "₦" ||
            (matchAmt[3] || "").toUpperCase() === "NGN" ||
            (mem.currency === "NGN" && !matchAmt[1] && !matchAmt[3]);
          if (Number.isFinite(val) && val > 0) {
            targetUsd = isNgn ? Math.max(1, val / ngnPerUsd) : val;
          }
          customTitle = raw.replace(matchAmt[0], "").trim() || mem.wizard.title;
        }
        mem.wizard.title = customTitle.slice(0, 56) || "Payment Link";
        mem.wizard.targetUsd = Math.min(50000, Math.max(1, targetUsd));
        mem.wizard.step = "confirm";

        const targetXlm = Math.max(1, Number((mem.wizard.targetUsd / xlmUsd).toFixed(2)));
        const tFmt = formatFiatFirstFromXlm(targetXlm, { ngnPerUsd, xlmUsd }, mem.currency);
        const feeFmt = formatFiatFirstFromXlm(STELLAR_CONFIG.estimatedFeeXlm, { ngnPerUsd, xlmUsd }, mem.currency);
        const userWallet = await getOrProvisionTelegramWallet(effectiveUserId);

        return {
          text: [
            `*Confirm New Payment Link*`,
            testnetLine(),
            ``,
            `Title: *${mem.wizard.title}*`,
            `Target: *${tFmt.primaryFiat}* (${tFmt.secondaryFiat} · ${tFmt.xlmText})`,
            `Split: *${mem.wizard.walletPct}% Wallet · ${mem.wizard.savingsPct}% Savings · ${mem.wizard.spendPct}% Spend*`,
            `Destination wallet: \`${shortenStellar(userWallet.publicKey, 6)}\` (your Testnet wallet)`,
            `Network fee: ${feeFmt.primaryFiat} (${feeFmt.xlmText}) · ngPAY fee: $0`,
          ].join("\n"),
          buttons: [
            [
              { text: "Confirm & Create Link", callback_data: "wiz_link_confirm" },
              { text: "Cancel", callback_data: "cancel" },
            ],
          ],
        };
      }

      if (mem.wizard.kind === "create_budget" && mem.wizard.step === "recipient") {
        const addr = raw.trim();
        const errMsg = validateStellarAddress(addr, "Recipient wallet");
        if (errMsg) {
          return {
            text: [
              `${errMsg}`,
              `Paste a valid 56-character Stellar address starting with \`G\`, or tap *Use Sample Testnet Recipient* below:`,
            ].join("\n"),
            buttons: [
              [
                {
                  text: "Use Sample Testnet Recipient",
                  callback_data: `wiz_budget_ben ${EXAMPLE_BENEFICIARY}`,
                },
              ],
              [{ text: "Cancel", callback_data: "cancel" }],
            ],
          };
        }
        return handleTelegramInput({
          input: `wiz_budget_ben ${addr}`,
          baseUrl,
          userId: effectiveUserId,
        });
      }
    }

    // Currency preference toggle (`/currency NGN` or `/currency USD`)
    if (cmd === "currency") {
      const choice = (args[0] || "").toUpperCase();
      if (choice === "NGN" || choice === "USD") {
        mem.currency = choice;
      } else {
        mem.currency = mem.currency === "USD" ? "NGN" : "USD";
      }
      return {
        text: [
          `*Display currency updated to ${mem.currency}.*`,
          `All balances, invoices, and payment confirmations will now show ${mem.currency} first (with equivalent XLM underneath).`,
        ].join("\n"),
        buttons: [
          [
            { text: "My money", callback_data: "wallet" },
            { text: "Home menu", callback_data: "start" },
          ],
        ],
      };
    }

    // 1. /start — Task-first, plain English, zero ledger/protocol jargon, pinned anti-phishing trust
    if (cmd === "start" || cmd === "menu") {
      const [userWallet, { ngnPerUsd, xlmUsd }] = await Promise.all([
        getOrProvisionTelegramWallet(effectiveUserId),
        getRates(),
      ]);

      const returning = !userWallet.newlyCreated || mem.seenBefore;
      mem.walletAddress = userWallet.publicKey;
      mem.seenBefore = true;

      const balFmt = formatFiatFirstFromXlm(
        userWallet.xlm,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      const text = [
        `*ngPAY Orbit — Money that routes itself.*`,
        testnetLine(),
        ``,
        returning
          ? `Welcome back! Your balance: *${balFmt.primaryFiat}* (${balFmt.secondaryFiat} · ${balFmt.xlmText})`
          : `Your personal Testnet demo wallet is ready with *${balFmt.primaryFiat}* (${balFmt.secondaryFiat} · ${balFmt.xlmText}) to test everything free.`,
        ``,
        `Official bot: \`@${STELLAR_CONFIG.officialTelegramHandle}\` — we will *never* ask for your recovery phrase or secret key.`,
        `What would you like to do?`,
      ].join("\n");

      return {
        text,
        buttons: [
          [
            { text: "Get paid — create a link", callback_data: "newlink" },
            { text: "Pay someone", callback_data: "paymenu" },
          ],
          [
            { text: "My money", callback_data: "wallet" },
            { text: "Family budget", callback_data: "budget" },
          ],
          [miniAppBtn("Open ngPAY Orbit App", "/", baseUrl)],
          [
            { text: "Help & examples", callback_data: "help" },
            { text: "Advanced", callback_data: "advanced" },
          ],
        ],
      };
    }

    // 2. /help — Plain-English commands & real examples
    if (cmd === "help") {
      return {
        text: [
          `*ngPAY Orbit Help*`,
          testnetLine(),
          ``,
          `*Everyday actions:*`,
          `- \`/newlink\` — Create a shareable payment link that auto-splits`,
          `- \`/pay 1001 $5\` — Review & pay an invoice (you always confirm first)`,
          `- \`/wallet\` — See your balance in ${mem.currency} & your links`,
          `- \`/budget\` — Set or check a weekly family/team spending limit`,
          `- \`/rates\` or \`/quote 50000\` — Check protected USD/NGN exchange rates`,
          `- \`/cashout\` — Try Testnet cash-in/cash-out partners`,
          `- \`/currency NGN\` or \`/currency USD\` — Switch your primary currency`,
          ``,
          `*Security:* Official handle is \`@${STELLAR_CONFIG.officialTelegramHandle}\`. We never ask for your recovery phrase or secret key.`,
          `Need ledger proof, contract IDs, or developer tools? Tap *Advanced* below.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Get paid — create a link", callback_data: "newlink" },
            { text: "Pay someone", callback_data: "paymenu" },
          ],
          [
            { text: "My money", callback_data: "wallet" },
            { text: "Advanced", callback_data: "advanced" },
          ],
        ],
      };
    }

    // 3. /wallet ("My money") — Personal fiat + XLM balance, own links, & plain custody statement
    if (cmd === "wallet" || cmd === "fund") {
      const { ngnPerUsd, xlmUsd } = await getRates();

      if (cmd === "fund") {
        const targetAddr = args[0]?.startsWith("G")
          ? args[0]
          : (await getOrProvisionTelegramWallet(effectiveUserId)).publicKey;
        const badAddr = validateStellarAddress(targetAddr);
        if (badAddr) {
          return {
            text: `${badAddr}\nTap *My money* to top up your own Testnet wallet instead.`,
            buttons: [[{ text: "My money", callback_data: "wallet" }]],
          };
        }
        const ok = await fundTestnetAccount(targetAddr);
        const bal = await getAccountBalances(targetAddr);
        const balFmt = formatFiatFirstFromXlm(
          bal.xlm,
          { ngnPerUsd, xlmUsd },
          mem.currency
        );
        return {
          text: [
            `*Testnet Top-Up:* ${ok ? "Added free Testnet play tokens" : "Wallet already funded (or faucet busy — retry in 10s)"}`,
            `Balance: *${balFmt.primaryFiat}* (${balFmt.secondaryFiat} · ${balFmt.xlmText})`,
            `Wallet: \`${targetAddr}\``,
          ].join("\n"),
          buttons: [
            [{ text: "My money", callback_data: "wallet" }],
            [miniAppBtn("Open ngPAY Orbit App", "/", baseUrl)],
          ],
        };
      }

      if (args[0]?.startsWith("G")) {
        const badAddr = validateStellarAddress(args[0]);
        if (badAddr) {
          return {
            text: `${badAddr}\nPaste a full 56-character Stellar address starting with G.`,
            buttons: [[{ text: "My money", callback_data: "wallet" }]],
          };
        }
        const bal = await getAccountBalances(args[0]);
        const balFmt = formatFiatFirstFromXlm(
          bal.xlm,
          { ngnPerUsd, xlmUsd },
          mem.currency
        );
        return {
          text: [
            `*Stellar Testnet Account Lookup*`,
            `Wallet: \`${args[0]}\``,
            `Status: ${bal.funded ? "Active on Testnet" : "Not activated yet"}`,
            `Balance: *${balFmt.primaryFiat}* (${balFmt.secondaryFiat} · ${balFmt.xlmText})`,
          ].join("\n"),
          buttons: [
            [{ text: "Add Free Testnet Tokens", callback_data: `fund ${args[0]}` }],
            [{ text: "Verify on Ledger", url: stellarExpertAccountUrl(args[0]) }],
          ],
        };
      }

      const w = await getOrProvisionTelegramWallet(effectiveUserId);
      mem.walletAddress = w.publicKey;
      mem.seenBefore = true;

      const myLinksState = await getRouterState({ owner: w.publicKey }).catch(
        () => ({ links: [] as Array<Record<string, unknown>> })
      );
      const balFmt = formatFiatFirstFromXlm(
        w.xlm,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      const myLinkLines = myLinksState.links.slice(0, 3).map((rawLink) => {
        const l = rawLink as Record<string, unknown>;
        const recXlm = fromStroops(String(l.funded_amount || "0"));
        const recFmt = formatFiatFirstFromXlm(
          recXlm,
          { ngnPerUsd, xlmUsd },
          mem.currency
        );
        return `- *#${l.id}* ${l.title} — ${recFmt.primaryFiat} (${recFmt.xlmText})`;
      });

      const otherCur: BotCurrency = mem.currency === "USD" ? "NGN" : "USD";

      return {
        text: [
          `*My Money (Stellar Testnet)*`,
          testnetLine(),
          ``,
          `Balance: *${balFmt.primaryFiat}*`,
          `Equivalent: ${balFmt.secondaryFiat} · ${balFmt.xlmText}`,
          `Your wallet address: \`${w.publicKey}\``,
          ``,
          `*Your Payment Links (${myLinksState.links.length}):*`,
          ...(myLinkLines.length
            ? myLinkLines
            : ["None yet — tap *Get paid — create a link* to make your first one."]),
          ``,
          `_Custody note: This is a custodial Testnet demo wallet — the ngPAY server holds its demo signer, linked consistently to your Telegram account so you never lose it while testing. It is not a self-custody wallet. Never send real mainnet money here._`,
        ].join("\n"),
        buttons: [
          [
            { text: "Get paid — create a link", callback_data: "newlink" },
            { text: `Switch to ${otherCur}`, callback_data: `currency ${otherCur}` },
          ],
          [
            { text: "Refresh balance", callback_data: "wallet" },
            { text: "Top up Testnet tokens", callback_data: `fund ${w.publicKey}` },
          ],
          [
            { text: "Verify on Ledger", url: stellarExpertAccountUrl(w.publicKey) },
            miniAppBtn("Open App", "/", baseUrl),
          ],
        ],
      };
    }

    // 4. /paymenu — Friendly entry point for "Pay someone"
    if (cmd === "paymenu") {
      const [{ ngnPerUsd, xlmUsd }, state] = await Promise.all([
        getRates(),
        getRouterState(),
      ]);
      const sample = (state.links[0] as Record<string, unknown> | undefined) || null;
      const sampleId = sample ? String(sample.id) : "1001";
      const sampleTitle = sample ? String(sample.title) : "Sample Invoice";
      const twoUsdFmt = formatFiatFirstFromXlm(
        2 / xlmUsd,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      return {
        text: [
          `*Pay Someone (Stellar Testnet)*`,
          testnetLine(),
          ``,
          `Send \`/pay <linkId> <amount>\` to review any invoice before paying — for example:`,
          `- \`/pay ${sampleId} $5\` (in US dollars)`,
          `- \`/pay ${sampleId} 5000NGN\` (in Naira)`,
          ``,
          `You will always see the exact fiat total, recipient, and network fee and tap *Confirm* before any funds move.`,
          `Or try the sample invoice *#${sampleId}* (${sampleTitle}) for ${twoUsdFmt.primaryFiat}:`,
        ].join("\n"),
        buttons: [
          [
            { text: `Review #${sampleId} ($2)`, callback_data: `pay ${sampleId} $2` },
            { text: `Review #${sampleId} ($5)`, callback_data: `pay ${sampleId} $5` },
          ],
          [
            miniAppBtn(`Open Checkout #${sampleId}`, `/pay/${sampleId}`, baseUrl),
            { text: "Home menu", callback_data: "start" },
          ],
        ],
      };
    }

    // 5. /pay <linkId> [amount] — ALWAYS asks confirmation with fiat + XLM + fee + total before executing!
    if (cmd === "pay") {
      const linkId = (args[0] || "").trim();
      if (!linkId) {
        return handleTelegramInput({
          input: "/paymenu",
          baseUrl,
          userId: effectiveUserId,
        });
      }
      if (!/^\d+$/.test(linkId)) {
        return {
          text: [
            `That doesn't look like an invoice link number.`,
            `Try \`/pay 1001 $5\` — the link number comes right after \`/pay\`.`,
          ].join("\n"),
          buttons: [
            [{ text: "Review Sample #1001 ($2)", callback_data: "pay 1001 $2" }],
            [{ text: "Home menu", callback_data: "start" }],
          ],
        };
      }

      const [{ ngnPerUsd, xlmUsd }, linkRes, userWallet] = await Promise.all([
        getRates(),
        getRouterLinkById(linkId),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);
      const l = linkRes.link as Record<string, unknown>;
      const parsed = parseFlexibleAmountToXlm(
        args[1],
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const feeXlm = STELLAR_CONFIG.estimatedFeeXlm;
      const amtFmt = formatFiatFirstFromXlm(
        parsed.xlm,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const feeFmt = formatFiatFirstFromXlm(
        feeXlm,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const totalFmt = formatFiatFirstFromXlm(
        parsed.xlm + feeXlm,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      const ownerStr = String(l.owner || "");
      return {
        text: [
          `*Confirm Payment — Review Before Sending*`,
          testnetLine(),
          ``,
          `Invoice: *#${l.id} — ${l.title}*`,
          `Recipient: \`${shortenStellar(ownerStr, 6)}\` (unverified Testnet sender)`,
          `Paying from: \`${shortenStellar(userWallet.publicKey, 5)}\` (server-held Testnet demo signer — custodial demo only)`,
          ``,
          `Amount: *${amtFmt.primaryFiat}* (${amtFmt.secondaryFiat} · ${amtFmt.xlmText})`,
          `Network fee: ${feeFmt.primaryFiat} (${feeFmt.xlmText}) · ngPAY fee: $0`,
          `*Total: ${totalFmt.primaryFiat}* (${totalFmt.secondaryFiat} · ${totalFmt.xlmText})`,
          ``,
          `Auto-split: ${Number(l.split_wallet_bps) / 100}% Wallet · ${Number(l.split_yield_bps) / 100}% Savings · ${Number(l.split_spend_bps) / 100}% Spend`,
          ``,
          `Tap *Confirm & Pay* below to send on Stellar Testnet, or *Cancel*.`,
        ].join("\n"),
        buttons: [
          [
            {
              text: `Confirm & Pay ${amtFmt.primaryFiat}`,
              callback_data: `confirm_pay ${l.id} ${parsed.xlm}`,
            },
            { text: "Cancel", callback_data: "cancel" },
          ],
          [miniAppBtn(`Inspect Checkout #${l.id}`, `/pay/${l.id}`, baseUrl)],
        ],
      };
    }

    // 5b. confirm_pay <linkId> <amountXlm> — Executes ONLY after explicit user confirmation!
    // Signing: server-held Testnet demo signer (telegram-wallet.ts, custodial
    // demo only, refuses mainnet); fallback is an ephemeral demo signer.
    if (cmd === "confirm_pay") {
      const linkId = (args[0] || "1001").trim();
      const amount = Math.min(500, Math.max(0.5, Number(args[1] || 15)));
      const routerId = STELLAR_CONFIG.contracts.router;
      const [{ ngnPerUsd, xlmUsd }, userWallet] = await Promise.all([
        getRates(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);

      let txHash = "";
      let explorerUrl = "";
      let split: Record<string, string> = {};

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
        txHash = dep.hash;
        explorerUrl = stellarExpertTxUrl(dep.hash);
        split = serializeBigInts(dep.returnValue) as Record<string, string>;
      } else {
        const res = await runRouterDemoPayExistingLink({
          linkId,
          amountXlm: amount,
        });
        txHash = res.tx.hash;
        explorerUrl = res.tx.explorerUrl;
        split = res.split as Record<string, string>;
      }

      const paidFmt = formatFiatFirstFromXlm(
        amount,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const wFmt = formatFiatFirstFromXlm(
        fromStroops(split.to_wallet || "0"),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const sFmt = formatFiatFirstFromXlm(
        fromStroops(split.to_yield || "0"),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const pFmt = formatFiatFirstFromXlm(
        fromStroops(split.to_spend || "0"),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      return {
        text: [
          `*Payment Receipt — Settled on Stellar Testnet*`,
          testnetLine(),
          ``,
          `Invoice: *#${linkId}*`,
          `Paid: *${paidFmt.primaryFiat}* (${paidFmt.secondaryFiat} · ${paidFmt.xlmText})`,
          `Split:`,
          `- Wallet: ${wFmt.primaryFiat} (${wFmt.xlmText})`,
          `- Savings: ${sFmt.primaryFiat} (${sFmt.xlmText})`,
          `- Spend: ${pFmt.primaryFiat} (${pFmt.xlmText})`,
          `Receipt ID: \`${shortenStellar(txHash, 6)}\``,
          `_Signed by the server-held Testnet demo signer (custodial demo only)._`,
        ].join("\n"),
        buttons: [
          [
            { text: "Verify on Ledger", url: explorerUrl },
            miniAppBtn(`Open Receipt #${linkId}`, `/pay/${linkId}`, baseUrl),
          ],
          [
            { text: "My money", callback_data: "wallet" },
            { text: "Home menu", callback_data: "start" },
          ],
        ],
      };
    }

    // 6. /newlink — P2 Guided In-Chat Payment Link Wizard (purpose -> split -> target -> confirm -> create!)
    if (cmd === "newlink") {
      mem.wizard = {
        kind: "create_link",
        step: "purpose",
        mode: "FreelancerInvoice",
        walletPct: 60,
        savingsPct: 25,
        spendPct: 15,
        title: "Freelancer Invoice",
        targetUsd: 100,
      };
      return {
        text: [
          `*Step 1 of 3 — Create a Payment Link*`,
          testnetLine(),
          ``,
          `What is this payment link for? Pick one below (or open the full builder in the app):`,
        ].join("\n"),
        buttons: [
          [
            { text: "Freelancer Invoice", callback_data: "wiz_link_mode FreelancerInvoice" },
            { text: "Family Request", callback_data: "wiz_link_mode PayForMe" },
          ],
          [
            { text: "Group Pool", callback_data: "wiz_link_mode GroupPool" },
            miniAppBtn("Open Link Builder", "/links", baseUrl),
          ],
          [{ text: "Cancel", callback_data: "cancel" }],
        ],
      };
    }

    if (cmd === "wiz_link_mode") {
      const modeArg =
        args[0] === "PayForMe" || args[0] === "GroupPool"
          ? args[0]
          : "FreelancerInvoice";
      const defaultTitle =
        modeArg === "PayForMe"
          ? "Family Support Request"
          : modeArg === "GroupPool"
          ? "Group Pool"
          : "Freelancer Invoice";
      mem.wizard = {
        kind: "create_link",
        step: "split",
        mode: modeArg,
        walletPct: 60,
        savingsPct: 25,
        spendPct: 15,
        title: defaultTitle,
        targetUsd: 100,
      };
      return {
        text: [
          `*Step 2 of 3 — Choose Your Auto-Split*`,
          `Link type: *${defaultTitle}*`,
          ``,
          `How should every incoming payment split between *Wallet / Savings / Spend*?`,
          `_Savings sends that slice to your wallet — no yield rate is promised on Testnet._`,
        ].join("\n"),
        buttons: [
          [
            { text: "60 / 25 / 15 (Freelancer)", callback_data: "wiz_link_split 60 25 15" },
            { text: "50 / 30 / 20 (Balanced)", callback_data: "wiz_link_split 50 30 20" },
          ],
          [
            { text: "30 / 50 / 20 (Save More)", callback_data: "wiz_link_split 30 50 20" },
            { text: "Custom %", callback_data: "wiz_link_custom_split" },
          ],
          [{ text: "Cancel", callback_data: "cancel" }],
        ],
      };
    }

    if (cmd === "wiz_link_custom_split") {
      if (!mem.wizard || mem.wizard.kind !== "create_link") {
        mem.wizard = {
          kind: "create_link",
          step: "custom_split",
          mode: "FreelancerInvoice",
          walletPct: 60,
          savingsPct: 25,
          spendPct: 15,
          title: "Payment Link",
          targetUsd: 100,
        };
      } else {
        mem.wizard.step = "custom_split";
      }
      return {
        text: [
          `*Enter Custom Split Percentages*`,
          `Reply with three numbers that add up to 100 (Wallet / Savings / Spend).`,
          `Example: \`70/20/10\``,
        ].join("\n"),
        buttons: [[{ text: "Cancel", callback_data: "cancel" }]],
      };
    }

    if (cmd === "wiz_link_split") {
      const w = Number(args[0] || 60);
      const s = Number(args[1] || 25);
      const p = Number(args[2] || 15);
      if (w + s + p !== 100) {
        return {
          text: `Those percentages total ${w + s + p}%. Pick a preset totaling 100% below.`,
          buttons: [[{ text: "Try Again", callback_data: "newlink" }]],
        };
      }
      const prev =
        mem.wizard?.kind === "create_link"
          ? mem.wizard
          : {
              kind: "create_link" as const,
              step: "target" as const,
              mode: "FreelancerInvoice" as const,
              title: "Freelancer Invoice",
              targetUsd: 100,
              walletPct: w,
              savingsPct: s,
              spendPct: p,
            };
      mem.wizard = { ...prev, walletPct: w, savingsPct: s, spendPct: p, step: "target" };

      return {
        text: [
          `*Step 3 of 3 — Set Target Amount*`,
          `Split: *${w}% Wallet · ${s}% Savings · ${p}% Spend*`,
          ``,
          `Pick a target amount below, or reply with a custom title & amount (for example: \`April Retainer $200\` or \`Groceries 50000NGN\`):`,
        ].join("\n"),
        buttons: [
          [
            { text: "$25 Target", callback_data: "wiz_link_amt 25" },
            { text: "$100 Target", callback_data: "wiz_link_amt 100" },
            { text: "$500 Target", callback_data: "wiz_link_amt 500" },
          ],
          [{ text: "Cancel", callback_data: "cancel" }],
        ],
      };
    }

    if (cmd === "wiz_link_amt") {
      const usd = Math.min(50000, Math.max(1, Number(args[0] || 100)));
      const prev =
        mem.wizard?.kind === "create_link"
          ? mem.wizard
          : {
              kind: "create_link" as const,
              step: "confirm" as const,
              mode: "FreelancerInvoice" as const,
              walletPct: 60,
              savingsPct: 25,
              spendPct: 15,
              title: "Payment Link",
              targetUsd: usd,
            };
      mem.wizard = { ...prev, targetUsd: usd, step: "confirm" };

      const [{ ngnPerUsd, xlmUsd }, userWallet] = await Promise.all([
        getRates(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);
      const targetXlm = Math.max(1, Number((usd / xlmUsd).toFixed(2)));
      const tFmt = formatFiatFirstFromXlm(targetXlm, { ngnPerUsd, xlmUsd }, mem.currency);
      const feeFmt = formatFiatFirstFromXlm(STELLAR_CONFIG.estimatedFeeXlm, { ngnPerUsd, xlmUsd }, mem.currency);

      return {
        text: [
          `*Confirm New Payment Link*`,
          testnetLine(),
          ``,
          `Title: *${mem.wizard.title}*`,
          `Target: *${tFmt.primaryFiat}* (${tFmt.secondaryFiat} · ${tFmt.xlmText})`,
          `Split: *${mem.wizard.walletPct}% Wallet · ${mem.wizard.savingsPct}% Savings · ${mem.wizard.spendPct}% Spend*`,
          `Owner wallet: \`${shortenStellar(userWallet.publicKey, 6)}\``,
          `Network fee: ${feeFmt.primaryFiat} (${feeFmt.xlmText}) · ngPAY fee: $0`,
          ``,
          `Tap *Confirm & Create Link* to publish on Stellar Testnet.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Confirm & Create Link", callback_data: "wiz_link_confirm" },
            { text: "Cancel", callback_data: "cancel" },
          ],
        ],
      };
    }

    if (cmd === "wiz_link_confirm") {
      if (!mem.wizard || mem.wizard.kind !== "create_link") {
        return handleTelegramInput({ input: "/newlink", baseUrl, userId: effectiveUserId });
      }
      const cfg = mem.wizard;
      mem.wizard = undefined;

      const routerId = STELLAR_CONFIG.contracts.router;
      const [{ ngnPerUsd, xlmUsd }, userWallet] = await Promise.all([
        getRates(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);
      const targetXlm = Math.max(1, Number((cfg.targetUsd / xlmUsd).toFixed(2)));
      const reg = await invokeContractWithKeypair({
        keypair: userWallet.keypair,
        contractId: routerId,
        method: "register_link",
        args: [
          addressScVal(userWallet.publicKey),
          linkModeScVal(cfg.mode),
          nativeToScVal(cfg.title, { type: "string" }),
          addressScVal(STELLAR_CONFIG.assets.xlmSac),
          i128ScVal(toStroops(targetXlm)),
          u32ScVal(cfg.walletPct * 100),
          u32ScVal(cfg.savingsPct * 100),
          u32ScVal(cfg.spendPct * 100),
          addressScVal(userWallet.publicKey),
          addressScVal(userWallet.publicKey),
        ],
      });
      const linkIdStr = String(reg.returnValue ?? "");
      if (linkIdStr && !mem.recentLinkIds.includes(linkIdStr)) {
        mem.recentLinkIds.unshift(linkIdStr);
      }
      const tFmt = formatFiatFirstFromXlm(targetXlm, { ngnPerUsd, xlmUsd }, mem.currency);

      return {
        text: [
          `*Payment Link #${linkIdStr} Ready to Share!*`,
          testnetLine(),
          ``,
          `Title: *${cfg.title}*`,
          `Target: *${tFmt.primaryFiat}* (${tFmt.secondaryFiat} · ${tFmt.xlmText})`,
          `Split: *${cfg.walletPct}% Wallet · ${cfg.savingsPct}% Savings · ${cfg.spendPct}% Spend*`,
          `Share link: ${baseUrl}/pay/${linkIdStr}`,
          `Receipt ID: \`${shortenStellar(reg.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            miniAppBtn(`Open Checkout #${linkIdStr}`, `/pay/${linkIdStr}`, baseUrl),
            { text: "Review & Test Pay $2", callback_data: `pay ${linkIdStr} $2` },
          ],
          [
            { text: "Verify on Ledger", url: stellarExpertTxUrl(reg.hash) },
            { text: "My money", callback_data: "wallet" },
          ],
        ],
      };
    }

    // 6b. /newbudget — P2 Guided In-Chat Weekly Budget Wizard (cap -> recipient -> confirm -> create_allowance)
    if (cmd === "newbudget") {
      mem.wizard = {
        kind: "create_budget",
        step: "cap",
        weeklyCapUsd: 25,
        depositUsd: 50,
        beneficiary: "",
      };
      return {
        text: [
          `*Step 1 of 2 — Set a Weekly Spending Limit*`,
          testnetLine(),
          ``,
          `Pick a weekly spending limit for your family member or teammate (the vault deposits 2x the weekly limit upfront):`,
        ].join("\n"),
        buttons: [
          [
            { text: "$10 / week", callback_data: "wiz_budget_cap 10" },
            { text: "$25 / week", callback_data: "wiz_budget_cap 25" },
            { text: "$50 / week", callback_data: "wiz_budget_cap 50" },
          ],
          [
            miniAppBtn("Custom in App", "/vault", baseUrl),
            { text: "Cancel", callback_data: "cancel" },
          ],
        ],
      };
    }

    if (cmd === "wiz_budget_cap") {
      const capUsd = Math.min(500, Math.max(5, Number(args[0] || 25)));
      mem.wizard = {
        kind: "create_budget",
        step: "recipient",
        weeklyCapUsd: capUsd,
        depositUsd: capUsd * 2,
        beneficiary: "",
      };
      return {
        text: [
          `*Step 2 of 2 — Who Is This Budget For?*`,
          `Weekly limit: *${formatUsd(capUsd)} / week* (Deposit: *${formatUsd(capUsd * 2)}*)`,
          ``,
          `Reply with the recipient's Stellar wallet address (starts with \`G\`, 56 chars) — or tap below to test with a sample Testnet recipient:`,
        ].join("\n"),
        buttons: [
          [
            {
              text: "Use Sample Testnet Recipient",
              callback_data: `wiz_budget_ben ${EXAMPLE_BENEFICIARY}`,
            },
          ],
          [{ text: "Cancel", callback_data: "cancel" }],
        ],
      };
    }

    if (cmd === "wiz_budget_ben") {
      const ben = (args[0] || "").trim();
      const invalid = validateStellarAddress(ben, "Recipient wallet");
      if (invalid) {
        return {
          text: `${invalid}\nPaste a full 56-character Stellar address starting with G.`,
          buttons: [[{ text: "Cancel", callback_data: "cancel" }]],
        };
      }
      const prev =
        mem.wizard?.kind === "create_budget"
          ? mem.wizard
          : {
              kind: "create_budget" as const,
              step: "confirm" as const,
              weeklyCapUsd: 25,
              depositUsd: 50,
              beneficiary: ben,
            };
      mem.wizard = { ...prev, beneficiary: ben, step: "confirm" };

      const { ngnPerUsd, xlmUsd } = await getRates();
      const depXlm = Math.max(2, Number((mem.wizard.depositUsd / xlmUsd).toFixed(2)));
      const capXlm = Math.max(1, Number((mem.wizard.weeklyCapUsd / xlmUsd).toFixed(2)));
      const feeXlm = STELLAR_CONFIG.estimatedFeeXlm;
      const depFmt = formatFiatFirstFromXlm(depXlm, { ngnPerUsd, xlmUsd }, mem.currency);
      const capFmt = formatFiatFirstFromXlm(capXlm, { ngnPerUsd, xlmUsd }, mem.currency);
      const feeFmt = formatFiatFirstFromXlm(feeXlm, { ngnPerUsd, xlmUsd }, mem.currency);
      const totFmt = formatFiatFirstFromXlm(depXlm + feeXlm, { ngnPerUsd, xlmUsd }, mem.currency);

      return {
        text: [
          `*Confirm Weekly Budget — Review Before Sending*`,
          testnetLine(),
          ``,
          `Recipient: \`${shortenStellar(ben, 6)}\` — correct?`,
          `Weekly limit: *${capFmt.primaryFiat}* (${capFmt.secondaryFiat} · ${capFmt.xlmText})`,
          `Upfront deposit: *${depFmt.primaryFiat}* (${depFmt.secondaryFiat} · ${depFmt.xlmText})`,
          `Network fee: ${feeFmt.primaryFiat} (${feeFmt.xlmText}) · ngPAY fee: $0`,
          `*Total: ${totFmt.primaryFiat}* (${totFmt.xlmText})`,
        ].join("\n"),
        buttons: [
          [
            { text: "Confirm & Fund Budget", callback_data: "wiz_budget_confirm" },
            { text: "Cancel", callback_data: "cancel" },
          ],
        ],
      };
    }

    if (cmd === "wiz_budget_confirm") {
      if (!mem.wizard || mem.wizard.kind !== "create_budget" || !mem.wizard.beneficiary) {
        return handleTelegramInput({ input: "/newbudget", baseUrl, userId: effectiveUserId });
      }
      const cfg = mem.wizard;
      mem.wizard = undefined;

      const vaultId = STELLAR_CONFIG.contracts.policyVault;
      const [{ ngnPerUsd, xlmUsd }, userWallet] = await Promise.all([
        getRates(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);
      const depXlm = Math.max(2, Number((cfg.depositUsd / xlmUsd).toFixed(2)));
      const capXlm = Math.max(1, Number((cfg.weeklyCapUsd / xlmUsd).toFixed(2)));
      const res = await invokeContractWithKeypair({
        keypair: userWallet.keypair,
        contractId: vaultId,
        method: "create_allowance",
        args: [
          addressScVal(userWallet.publicKey),
          addressScVal(cfg.beneficiary),
          addressScVal(STELLAR_CONFIG.assets.xlmSac),
          u64ScVal(7 * 86_400),
          i128ScVal(toStroops(capXlm)),
          i128ScVal(toStroops(depXlm)),
          xdr.ScVal.scvVec([]),
        ],
      });
      mem.lastVaultBeneficiary = cfg.beneficiary;
      const depFmt = formatFiatFirstFromXlm(depXlm, { ngnPerUsd, xlmUsd }, mem.currency);
      const capFmt = formatFiatFirstFromXlm(capXlm, { ngnPerUsd, xlmUsd }, mem.currency);

      return {
        text: [
          `*Weekly Budget Funded on Stellar Testnet!*`,
          testnetLine(),
          ``,
          `Recipient: \`${shortenStellar(cfg.beneficiary, 6)}\``,
          `Deposit: *${depFmt.primaryFiat}* (${depFmt.xlmText})`,
          `Weekly limit: *${capFmt.primaryFiat}* (${capFmt.xlmText})`,
          `Receipt ID: \`${shortenStellar(res.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            { text: "Check My Budget", callback_data: "budget" },
            { text: "Verify on Ledger", url: stellarExpertTxUrl(res.hash) },
          ],
          [miniAppBtn("Manage in App", "/vault", baseUrl)],
        ],
      };
    }

    if (cmd === "links" || cmd === "link") {
      const { ngnPerUsd, xlmUsd } = await getRates();

      if (cmd === "link" && args[0]) {
        const res = await getRouterLinkById(args[0]);
        const l = res.link as Record<string, unknown>;
        const recFmt = formatFiatFirstFromXlm(
          fromStroops(String(l.funded_amount)),
          { ngnPerUsd, xlmUsd },
          mem.currency
        );
        const targetFmt = formatFiatFirstFromXlm(
          fromStroops(String(l.target_amount)),
          { ngnPerUsd, xlmUsd },
          mem.currency
        );
        return {
          text: [
            `*Orbit Link #${l.id} — ${l.title}*`,
            testnetLine(),
            ``,
            `Received: *${recFmt.primaryFiat}* (${recFmt.xlmText}) of ${targetFmt.primaryFiat} goal`,
            `Split: *${Number(l.split_wallet_bps) / 100}% Wallet · ${Number(l.split_yield_bps) / 100}% Savings · ${Number(l.split_spend_bps) / 100}% Spend*`,
            `Recipient: \`${shortenStellar(String(l.owner || ""), 6)}\``,
          ].join("\n"),
          buttons: [
            [
              miniAppBtn(`Open Checkout #${l.id}`, `/pay/${l.id}`, baseUrl),
              { text: "Review & Pay $2", callback_data: `pay ${l.id} $2` },
            ],
          ],
        };
      }

      const state = await getRouterState();
      const volFmt = formatFiatFirstFromXlm(
        fromStroops(state.stats.total_volume),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const lines = state.links.slice(0, 5).map((rawLink) => {
        const l = rawLink as Record<string, unknown>;
        const f = formatFiatFirstFromXlm(
          fromStroops(String(l.funded_amount)),
          { ngnPerUsd, xlmUsd },
          mem.currency
        );
        return `- *#${l.id}* ${l.title} — ${f.primaryFiat} (${f.xlmText})`;
      });

      return {
        text: [
          `*Orbit Links — Active on Stellar Testnet*`,
          `Active links: *${state.stats.total_links}* · Total routed: *${volFmt.primaryFiat}* (${volFmt.xlmText})`,
          ``,
          ...(lines.length ? lines : ["No links created yet."]),
          ``,
          `Use \`/pay 1001 $5\` to review & pay an invoice, or tap below to create your own:`,
        ].join("\n"),
        buttons: [
          [
            { text: "Get paid — create a link", callback_data: "newlink" },
            { text: "Inspect #1001", callback_data: "link 1001" },
          ],
          [miniAppBtn("Open Payment Links", "/links", baseUrl)],
        ],
      };
    }

    // 7. /split — Asks confirmation with fiat total before executing on Testnet!
    if (cmd === "split") {
      const amount = Math.min(200, Math.max(1, Number(args[0] || 20)));
      const wPct = Number(args[1] || 60);
      const sPct = Number(args[2] || 25);
      const pPct = Number(args[3] || 15);
      if (wPct + sPct + pPct !== 100) {
        return {
          text: `Split percentages must total 100% (got ${wPct + sPct + pPct}%). Pick one of the presets below.`,
          buttons: [[{ text: "Choose Split Preset", callback_data: "newlink" }]],
        };
      }
      const { ngnPerUsd, xlmUsd } = await getRates();
      const feeXlm = STELLAR_CONFIG.estimatedFeeXlm * 2;
      const amtFmt = formatFiatFirstFromXlm(
        amount,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const feeFmt = formatFiatFirstFromXlm(
        feeXlm,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const totalFmt = formatFiatFirstFromXlm(
        amount + feeXlm,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      return {
        text: [
          `*Confirm New Payment Link & Test Split*`,
          testnetLine(),
          ``,
          `This will create a new payment link owned by your Testnet wallet and send a sample split payment to verify it works.`,
          `Split rule: *${wPct}% Wallet · ${sPct}% Savings · ${pPct}% Spend*`,
          `Sample payment: *${amtFmt.primaryFiat}* (${amtFmt.secondaryFiat} · ${amtFmt.xlmText})`,
          `Network fee: ${feeFmt.primaryFiat} (${feeFmt.xlmText})`,
          `*Total: ${totalFmt.primaryFiat}* (${totalFmt.xlmText})`,
          ``,
          `Tap *Confirm & Create* to proceed, or *Cancel*.`,
        ].join("\n"),
        buttons: [
          [
            {
              text: `Confirm & Create (${wPct}/${sPct}/${pPct})`,
              callback_data: `confirm_split ${amount} ${wPct} ${sPct} ${pPct}`,
            },
            { text: "Cancel", callback_data: "cancel" },
          ],
        ],
      };
    }

    if (cmd === "confirm_split") {
      const amount = Math.min(200, Math.max(1, Number(args[0] || 20)));
      const wPct = Number(args[1] || 60);
      const sPct = Number(args[2] || 25);
      const pPct = Number(args[3] || 15);
      const routerId = STELLAR_CONFIG.contracts.router;
      const [{ ngnPerUsd, xlmUsd }, userWallet] = await Promise.all([
        getRates(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);

      let linkIdStr = "";
      let txHash = "";
      let explorerUrl = "";
      let split: Record<string, string> = {};

      if (userWallet.funded && routerId) {
        const assetSac = STELLAR_CONFIG.assets.xlmSac;
        // Route safely to the user's OWN wallet address (never hardcoded demo wallets!)
        const reg = await invokeContractWithKeypair({
          keypair: userWallet.keypair,
          contractId: routerId,
          method: "register_link",
          args: [
            addressScVal(userWallet.publicKey),
            linkModeScVal("FreelancerInvoice"),
            nativeToScVal("Telegram Payment Link", { type: "string" }),
            addressScVal(assetSac),
            i128ScVal(toStroops(amount * 2)),
            u32ScVal(wPct * 100),
            u32ScVal(sPct * 100),
            u32ScVal(pPct * 100),
            addressScVal(userWallet.publicKey),
            addressScVal(userWallet.publicKey),
          ],
        });

        const linkId = BigInt(String(reg.returnValue ?? 1001));
        linkIdStr = linkId.toString();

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
        txHash = dep.hash;
        explorerUrl = stellarExpertTxUrl(dep.hash);
        split = serializeBigInts(dep.returnValue) as Record<string, string>;
      } else {
        const res = await runRouterDemoSplit({
          title: "Telegram Payment Link",
          mode: "FreelancerInvoice",
          depositXlm: amount,
          splitWalletBps: wPct * 100,
          splitYieldBps: sPct * 100,
          splitSpendBps: pPct * 100,
        });
        linkIdStr = res.linkId;
        txHash = res.depositMuxedTx.hash;
        explorerUrl = res.depositMuxedTx.explorerUrl;
        split = res.split as Record<string, string>;
      }

      if (!mem.recentLinkIds.includes(linkIdStr)) {
        mem.recentLinkIds.unshift(linkIdStr);
      }

      const paidFmt = formatFiatFirstFromXlm(
        amount,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const wFmt = formatFiatFirstFromXlm(
        fromStroops(split.to_wallet || "0"),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const sFmt = formatFiatFirstFromXlm(
        fromStroops(split.to_yield || "0"),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const pFmt = formatFiatFirstFromXlm(
        fromStroops(split.to_spend || "0"),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      return {
        text: [
          `*Payment Link #${linkIdStr} Created & Tested!*`,
          testnetLine(),
          ``,
          `Shareable checkout: ${baseUrl}/pay/${linkIdStr}`,
          `Sample payment settled: *${paidFmt.primaryFiat}* (${paidFmt.secondaryFiat} · ${paidFmt.xlmText})`,
          `- Wallet (${wPct}%): ${wFmt.primaryFiat} (${wFmt.xlmText})`,
          `- Savings (${sPct}%): ${sFmt.primaryFiat} (${sFmt.xlmText})`,
          `- Spend (${pPct}%): ${pFmt.primaryFiat} (${pFmt.xlmText})`,
          `Receipt ID: \`${shortenStellar(txHash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            miniAppBtn(`Open Checkout #${linkIdStr}`, `/pay/${linkIdStr}`, baseUrl),
            { text: "Verify on Ledger", url: explorerUrl },
          ],
          [{ text: "My money", callback_data: "wallet" }],
        ],
      };
    }

    // 8. /budget or /vault — Plain-English family/team budgets with fiat amounts
    if (cmd === "budget" || cmd === "vault") {
      const [{ ngnPerUsd, xlmUsd }, userWallet] = await Promise.all([
        getRates(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);

      const sponsor = args[0]?.startsWith("G")
        ? args[0]
        : mem.lastVaultBeneficiary
        ? userWallet.publicKey
        : EXAMPLE_SPONSOR;
      const beneficiary = args[1]?.startsWith("G")
        ? args[1]
        : mem.lastVaultBeneficiary || EXAMPLE_BENEFICIARY;

      const state = await getVaultState({ sponsor, beneficiary });
      const p = state.policy as Record<string, unknown> | null;

      if (!p) {
        return {
          text: [
            `*Orbit Vault — Family & Team Budgets*`,
            testnetLine(),
            ``,
            `Give a family member or teammate a weekly spending limit with approved recipients and a 1-tap pause.`,
            `No active budget found for those addresses yet. Open the app to set up a new budget or inspect the sample budget:`,
          ].join("\n"),
          buttons: [
            [miniAppBtn("Set Up a Budget", "/vault", baseUrl)],
            [{ text: "Home menu", callback_data: "start" }],
          ],
        };
      }

      const balFmt = formatFiatFirstFromXlm(
        fromStroops(String(p.balance)),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const spentFmt = formatFiatFirstFromXlm(
        fromStroops(String(p.window_spent)),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const capFmt = formatFiatFirstFromXlm(
        fromStroops(String(p.max_per_period)),
        { ngnPerUsd, xlmUsd },
        mem.currency
      );

      return {
        text: [
          `*Orbit Vault — Active Weekly Budget*`,
          testnetLine(),
          ``,
          `Remaining balance: *${balFmt.primaryFiat}* (${balFmt.secondaryFiat} · ${balFmt.xlmText})`,
          `Spent this week: *${spentFmt.primaryFiat}* of *${capFmt.primaryFiat}* limit (${spentFmt.xlmText} / ${capFmt.xlmText})`,
          `Status: *${p.frozen ? "PAUSED" : "ACTIVE"}* · Backup lock: *${state.hasPqGuardian ? "ON" : "OFF"}*`,
        ].join("\n"),
        buttons: [
          [
            { text: "Create a Budget in Chat", callback_data: "newbudget" },
            miniAppBtn("Manage in App", "/vault", baseUrl),
          ],
          [
            { text: "Home menu", callback_data: "start" },
            { text: "Advanced", callback_data: "advanced" },
          ],
        ],
      };
    }

    // 9. /rates, /oracles, or /quote <NGN> — Protected exchange rates with % spread (no raw BPS)
    if (cmd === "rates" || cmd === "oracles" || cmd === "quote") {
      const { oracle: o, ngnPerUsd, xlmUsd } = await getRates();
      const ngnAmt = Number((args[0] || "50000").replace(/[^0-9.]/g, ""));
      const validNgn = Number.isFinite(ngnAmt) && ngnAmt > 0 ? ngnAmt : 50000;
      const usdEq = validNgn / ngnPerUsd;
      const xlmEq = xlmUsd > 0 ? usdEq / xlmUsd : 0;

      const xlmSpread = formatSpreadPercent(o.guardedOnChain.xlmGuard?.spread_bps);
      const eurSpread = formatSpreadPercent(o.guardedOnChain.eurGuard?.spread_bps);

      return {
        text: [
          `*FX Guard — Protected Exchange Rates (Stellar Testnet)*`,
          `Compares two independent feeds. If they disagree, quotes stop instead of guessing.`,
          ``,
          `- USD / NGN: *${formatNgn(ngnPerUsd)}*`,
          `- EUR / USD: *${formatUsd(o.fx.eurUsd, 4)}* (${eurSpread})`,
          `- GBP / USD: *${formatUsd(o.fx.gbpUsd, 4)}*`,
          `- XLM / USD: *${formatUsd(o.crypto.xlmUsd, 4)}* (${xlmSpread})`,
          ``,
          `*Estimate:*`,
          `${formatNgn(validNgn)} ≈ *${formatUsd(usdEq)} USD* (${xlmEq.toFixed(1)} XLM)`,
        ].join("\n"),
        buttons: [
          [
            { text: "Convert ₦100,000", callback_data: "quote 100000" },
            { text: "Convert ₦500,000", callback_data: "quote 500000" },
          ],
          [
            miniAppBtn("Open Rates & Cash-Out", "/rails", baseUrl),
            { text: "Home menu", callback_data: "start" },
          ],
        ],
      };
    }

    // 10. /ngn, /onramp, /offramp, /cashout, /sep24, /deposit, /withdraw — Paj Cash v2 NGN Ramp + SEP-24
    if (cmd === "ngn") {
      const paj = await getPajSnapshot();
      const modeBadge = paj.canExecuteLiveOrders
        ? "LIVE Stellar NGN orders active"
        : "Live Paj Cash NGN rates · Adapter preview (set PAJ_API_KEY for live NUBAN)";
      return {
        text: [
          `*Nigeria NGN On / Off-Ramp (Paj Cash v2)*`,
          `_${modeBadge}_`,
          ``,
          `- Cash-In (NGN → Stellar USDC): *${formatNgn(paj.rates.onRampRate)} / $1*`,
          `- Cash-Out (Stellar USDC → NGN Bank): *${formatNgn(paj.rates.offRampRate)} / $1*`,
          ``,
          `Examples:`,
          `- \`/onramp 20000\` — Buy Stellar USDC with ₦20,000`,
          `- \`/offramp 25 000013 0123456789\` — Cash out $25 USDC to Nigerian bank`,
          ``,
          `You always review the rate & destination and tap *Confirm* before any order opens.`,
        ].join("\n"),
        buttons: [
          [
            { text: "Buy USDC (₦20,000)", callback_data: "onramp 20000" },
            { text: "Buy USDC (₦50,000)", callback_data: "onramp 50000" },
          ],
          [
            miniAppBtn("Open Full NGN Ramp", "/rails", baseUrl),
            { text: "Testnet SEP-24 Partner", callback_data: "cashout" },
          ],
          [{ text: "Home menu", callback_data: "start" }],
        ],
      };
    }

    if (cmd === "onramp") {
      const ngnAmt = Math.round(Number((args[0] || "20000").replace(/[^0-9.]/g, "")));
      if (!Number.isFinite(ngnAmt) || ngnAmt < 1000) {
        return {
          text: `Minimum Naira on-ramp amount is ₦1,000.\nExample: \`/onramp 20000\``,
          buttons: [[{ text: "Buy USDC (₦20,000)", callback_data: "onramp 20000" }]],
        };
      }
      const [paj, userWallet] = await Promise.all([
        getPajSnapshot(),
        getOrProvisionTelegramWallet(effectiveUserId),
      ]);
      const estUsdc = ngnAmt / paj.rates.onRampRate;
      const modeLabel = paj.canExecuteLiveOrders
        ? "LIVE Paj Cash NGN bank transfer"
        : "PREVIEW ONLY — no real Naira moves";
      return {
        text: [
          `*Confirm NGN On-Ramp (Paj Cash v2)*`,
          `_${modeLabel}_`,
          ``,
          `You pay: *${formatNgn(ngnAmt)}*`,
          `You receive: *≈ ${formatUsd(estUsdc)} USDC* on Stellar`,
          `Rate: ${formatNgn(paj.rates.onRampRate)} / $1 USDC (ngPAY fee: $0)`,
          `Destination wallet: \`${shortenStellar(userWallet.publicKey, 6)}\``,
          ``,
          `Tap *Confirm* to ${paj.canExecuteLiveOrders ? "generate your transfer bank account" : "view the quote preview"}, or *Cancel*.`,
        ].join("\n"),
        buttons: [
          [
            { text: `Confirm ${formatNgn(ngnAmt)}`, callback_data: `confirm_onramp ${ngnAmt}` },
            { text: "Cancel", callback_data: "cancel" },
          ],
          [miniAppBtn("Open NGN Ramp in App", "/rails", baseUrl)],
        ],
      };
    }

    if (cmd === "confirm_onramp") {
      const ngnAmt = Math.round(Number(args[0] || 20000));
      const userWallet = await getOrProvisionTelegramWallet(effectiveUserId);
      const order = await createPajStellarOnrampOrder({
        fiatAmountNgn: ngnAmt,
        recipientStellar: userWallet.publicKey,
        webhookURL: `${baseUrl}/api/paj/webhook`,
      });
      return {
        text: [
          order.mode === "live_stellar"
            ? `*Live NGN Transfer Account Ready (Paj Cash v2)*`
            : `*NGN On-Ramp Preview (No Real Naira Moves)*`,
          ``,
          `Order ID: \`${order.id}\``,
          `Transfer exact amount: *${formatNgn(order.fiatAmount)}*`,
          `Receive: *≈ ${formatUsd(order.tokenAmount)} USDC* (${formatNgn(order.rate)} / $1)`,
          `Bank: *${order.bankName}*`,
          `Account: \`${order.accountNumber}\``,
          `Account Name: ${order.accountName}`,
          `Stellar Wallet: \`${shortenStellar(order.recipientStellar, 6)}\``,
          ``,
          order.note || "",
        ].join("\n"),
        buttons: [
          [miniAppBtn("Open NGN Ramp in App", "/rails", baseUrl)],
          [{ text: "Home menu", callback_data: "start" }],
        ],
      };
    }

    if (cmd === "offramp") {
      const usdAmt = Number((args[0] || "25").replace(/[^0-9.]/g, ""));
      const bankCode = (args[1] || "").trim();
      const acctNum = (args[2] || "").replace(/\s+/g, "");
      if (!Number.isFinite(usdAmt) || usdAmt < 1 || !bankCode || !/^\d{10}$/.test(acctNum)) {
        return {
          text: [
            `*Cash Out Stellar USDC to a Nigerian Bank*`,
            `Send \`/offramp <USD> <bankCode> <10-digit NUBAN>\` — or open the Mini App for the bank picker.`,
            `Example (GTBank \`000013\`): \`/offramp 25 000013 0123456789\``,
          ].join("\n"),
          buttons: [
            [miniAppBtn("Open Bank Cash-Out in App", "/rails", baseUrl)],
            [{ text: "NGN Rates", callback_data: "ngn" }],
          ],
        };
      }
      const paj = await getPajSnapshot();
      const estNgn = Math.round(usdAmt * paj.rates.offRampRate);
      const bankObj = paj.banks.find((b) => b.code === bankCode);
      const modeLabel = paj.canExecuteLiveOrders
        ? "LIVE Paj Cash NIBSS payout"
        : "PREVIEW ONLY — no real transfer";
      return {
        text: [
          `*Confirm Nigerian Bank Cash-Out (Paj Cash v2)*`,
          `_${modeLabel}_`,
          ``,
          `You send: *${formatUsd(usdAmt)} USDC* on Stellar`,
          `Bank receives: *≈ ${formatNgn(estNgn)}* (${formatNgn(paj.rates.offRampRate)} / $1)`,
          `Bank: *${bankObj?.name || bankCode}* · NUBAN \`${acctNum}\` — correct?`,
          `ngPAY fee: $0 (Paj rate includes partner spread)`,
        ].join("\n"),
        buttons: [
          [
            {
              text: `Confirm ${formatUsd(usdAmt)} → ${formatNgn(estNgn)}`,
              callback_data: `confirm_offramp ${usdAmt} ${bankCode} ${acctNum}`,
            },
            { text: "Cancel", callback_data: "cancel" },
          ],
        ],
      };
    }

    if (cmd === "confirm_offramp") {
      const usdAmt = Number(args[0] || 25);
      const bankCode = (args[1] || "000013").trim();
      const acctNum = (args[2] || "").replace(/\s+/g, "");
      const order = await createPajStellarOfframpOrder({
        amountUsdc: usdAmt,
        bankCode,
        accountNumber: acctNum,
        webhookURL: `${baseUrl}/api/paj/webhook`,
      });
      return {
        text: [
          order.mode === "live_stellar"
            ? `*Live Bank Cash-Out Ready (Paj Cash v2)*`
            : `*Bank Cash-Out Preview (No Real Funds Move)*`,
          ``,
          `Order ID: \`${order.id}\``,
          `Send: *${formatUsd(order.tokenAmount)} USDC*`,
          `Payout: *${formatNgn(order.fiatAmount)}* to *${order.payoutBankName}* (\`${order.payoutAccountNumber}\`)`,
          order.payoutAccountName ? `Account Holder: ${order.payoutAccountName}` : "",
          `Deposit Address: \`${order.depositAddress}\``,
          ``,
          order.note || "",
        ]
          .filter(Boolean)
          .join("\n"),
        buttons: [
          [miniAppBtn("Open NGN Ramp in App", "/rails", baseUrl)],
          [{ text: "Home menu", callback_data: "start" }],
        ],
      };
    }

    if (
      cmd === "cashout" ||
      cmd === "sep24" ||
      cmd === "deposit" ||
      cmd === "withdraw"
    ) {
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
            `*Testnet Cash-${cmd === "deposit" ? "In" : "Out"} Session Ready (${session.assetCode})*`,
            testnetLine(),
            ``,
            `Partner: \`${session.domain}\` (Stellar Testnet demo partner)`,
            `Wallet: \`${shortenStellar(session.account, 5)}\``,
            `Open the partner page below to preview the test flow.`,
          ].join("\n"),
          buttons: [
            [{ text: `Open Testnet Partner (${cmd})`, url: session.interactiveUrl }],
            [miniAppBtn("Open Rates & Cash-Out", "/rails", baseUrl)],
          ],
        };
      }

      const [snap, paj] = await Promise.all([getSep24Snapshot(), getPajSnapshot()]);
      return {
        text: [
          `*Cash-In & Cash-Out Partners*`,
          testnetLine(),
          ``,
          `- *Nigeria NGN (Paj Cash v2):* Buy *${formatNgn(paj.rates.onRampRate)}* / Sell *${formatNgn(paj.rates.offRampRate)}* per $1 (${paj.canExecuteLiveOrders ? "LIVE" : "Live rates · Adapter preview"})`,
          `- *Stellar Testnet SEP-24 Demo:* \`${snap.anchor.domain}\``,
          `- *Planned Mainnet Africa Partners:* LinkIO (NGNC), Yellow Card, MoneyGram`,
          ``,
          `Choose a ramp below:`,
        ].join("\n"),
        buttons: [
          [
            { text: "Nigeria NGN Ramp (Paj)", callback_data: "ngn" },
            miniAppBtn("Open NGN Ramp App", "/rails", baseUrl),
          ],
          [
            { text: "Try Testnet Cash-In", callback_data: "deposit SRT" },
            { text: "Try Testnet Cash-Out", callback_data: "withdraw SRT" },
          ],
        ],
      };
    }

    // 11. /advanced — All protocol details, ledger stats, W... tools, and backup lock demo live here!
    if (cmd === "advanced" || cmd === "status") {
      const [health, oracles, router] = await Promise.all([
        getOrbitHealth(),
        getOracleSnapshot(),
        getRouterState(),
      ]);
      const ledgerStr = health.latestLedger
        ? `Ledger #${health.latestLedger.sequence.toLocaleString()} (Protocol ${health.latestLedger.protocolVersion})`
        : "Stellar Testnet";
      const spread = formatSpreadPercent(
        oracles.guardedOnChain.xlmGuard?.spread_bps
      );

      return {
        text: [
          `*Advanced · Verify on Stellar Ledger*`,
          `Network: *${ledgerStr}*`,
          `Active payment links: *${router.stats.total_links}* · Settled splits: *${router.stats.total_deposits}*`,
          `Dual-oracle FX Guard: *${spread}*`,
          ``,
          `*Protocol tools (Stellar Testnet):*`,
          `- \`/oracles\` — Inspect Reflector + FX Guard feeds`,
          `- \`/muxed 1001\` — Encode or decode CAP-84 \`W...\` smart address`,
          `- \`/bridge 25\` — Preview cross-chain quote (mainnet adapter)`,
          `- \`/pqfreeze\` — Run 4-step Orbit Vault + ML-DSA-65 backup lock demo`,
        ].join("\n"),
        buttons: [
          [
            { text: "FX Guard Feeds", callback_data: "oracles" },
            { text: "Inspect W... #1001", callback_data: "muxed 1001" },
          ],
          [
            { text: "Cross-Chain Quote", callback_data: "bridge 25" },
            { text: "Backup Lock Demo", callback_data: "pqfreeze" },
          ],
          [
            {
              text: "Verify Contracts",
              url: stellarExpertContractUrl(STELLAR_CONFIG.contracts.router),
            },
            { text: "Back to Home", callback_data: "start" },
          ],
        ],
      };
    }

    // 12. Advanced protocol commands (accessible directly or via /advanced)
    if (cmd === "muxed") {
      const target = args[0] || "1001";
      if (target.startsWith("W")) {
        const dec = encodeOrDecodeMuxed("decode", { wAddress: target });
        return {
          text: [
            `*Decoded Smart Payment Address (CAP-84 W...)*`,
            `Contract: \`${dec.contractId}\``,
            `Payment Link ID: *#${dec.muxedId}*`,
          ].join("\n"),
          buttons: [
            [
              miniAppBtn(
                `Open Checkout #${dec.muxedId}`,
                `/pay/${dec.muxedId}`,
                baseUrl
              ),
            ],
          ],
        };
      }
      const enc = encodeOrDecodeMuxed("encode", { muxedId: target });
      return {
        text: [
          `*Encoded Smart Payment Address (CAP-84 W...)*`,
          `Payment Link ID: *#${enc.muxedId}*`,
          `W... Address: \`${enc.wAddress}\``,
        ].join("\n"),
        buttons: [[miniAppBtn("Open Payment Links", "/links", baseUrl)]],
      };
    }

    if (cmd === "pqfreeze" || cmd === "vaultdemo") {
      const [{ ngnPerUsd, xlmUsd }, res] = await Promise.all([
        getRates(),
        runVaultDemoLifecycle({
          fundXlm: 100,
          weeklyCapXlm: 50,
          spendXlm: 20,
        }),
      ]);
      const fundFmt = formatFiatFirstFromXlm(
        100,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      const spendFmt = formatFiatFirstFromXlm(
        20,
        { ngnPerUsd, xlmUsd },
        mem.currency
      );
      return {
        text: [
          `*Orbit Vault + Backup Emergency Lock Demo Settled*`,
          testnetLine(),
          ``,
          `1. Funded ${fundFmt.primaryFiat} (${fundFmt.xlmText}) budget: \`${shortenStellar(res.txs.createAllowance.hash, 6)}\``,
          `2. Paid ${spendFmt.primaryFiat} (${spendFmt.xlmText}) to approved merchant: \`${shortenStellar(res.txs.spendAllowance.hash, 6)}\``,
          `3. Bound ML-DSA-65 backup key: \`${shortenStellar(res.txs.setPqGuardian.hash, 6)}\``,
          `4. Triggered backup emergency lock on-chain: \`${shortenStellar(res.txs.pqEmergencyFreeze.hash, 6)}\``,
        ].join("\n"),
        buttons: [
          [
            {
              text: "Verify Lock on Ledger",
              url: res.txs.pqEmergencyFreeze.explorerUrl,
            },
            miniAppBtn("Open Budgets", "/vault", baseUrl),
          ],
        ],
      };
    }

    if (cmd === "bridge" || cmd === "cctp") {
      if (cmd === "cctp" && args[1]) {
        const dom = Number(args[0] || 0);
        const res = await lookupCctpAttestation(dom, args[1]);
        return {
          text: [
            `*Circle CCTP v2 Sandbox Status (Domain ${dom})*`,
            `Status code: ${res.status}`,
            `Result: ${res.ok ? "Attestation found" : "Not found on Testnet sandbox yet — verify the 0x hash and domain."}`,
          ].join("\n"),
          buttons: [[miniAppBtn("Open Rates & Cash-Out", "/rails", baseUrl)]],
        };
      }

      const [snap, userWallet, { ngnPerUsd }] = await Promise.all([
        getBridgeSnapshot(),
        getOrProvisionTelegramWallet(effectiveUserId),
        getRates(),
      ]);
      const usd = Number(args[0] || 25);
      const validUsd = Number.isFinite(usd) && usd > 0 ? usd : 25;
      let quoteLine = `Live quote preview routes: *${snap.nearIntents.origins.length}* tokens into Stellar.`;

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
            exactOutAmount: validUsd,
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
            quoteLine = `*Quote Preview (${origin.chainLabel} ${origin.symbol} -> Stellar ${dest.symbol}):*\nSend *${qObj.amountInFormatted}* -> Receive *${qObj.amountOutFormatted}* (≈ ${formatNgn(validUsd * ngnPerUsd)}) in ~${qObj.timeEstimate || 15}s`;
          }
        } catch {
          // keep summary line
        }
      }

      return {
        text: [
          `*Cross-Chain Quote Preview (Mainnet Adapter — Not Live Yet)*`,
          `Recipient: \`${shortenStellar(userWallet.publicKey, 5)}\``,
          ``,
          quoteLine,
          ``,
          `_Mainnet cross-chain swaps are adapter-stage previews only._`,
        ].join("\n"),
        buttons: [
          [
            { text: "Preview $50", callback_data: "bridge 50" },
            { text: "Preview $250", callback_data: "bridge 250" },
          ],
          [miniAppBtn("Open Rates & Cash-Out", "/rails", baseUrl)],
        ],
      };
    }

    // Unknown command: suggest closest real command with friendly recovery!
    const suggested = suggestClosestCommand(cmd);
    return {
      text: [
        `I didn't recognize \`/${cmd}\`.`,
        `Did you mean \`/${suggested}\`? Tap a button below or send \`/help\` for examples.`,
      ].join("\n"),
      buttons: [
        [
          { text: `Try /${suggested}`, callback_data: suggested },
          { text: "Help & examples", callback_data: "help" },
        ],
        [{ text: "Open Home Menu", callback_data: "start" }],
      ],
    };
  } catch (err) {
    return {
      text: formatHumanErrorForBot(err, { surface: "bot" }),
      buttons: [
        [
          { text: "Home menu", callback_data: "start" },
          { text: "Help", callback_data: "help" },
        ],
      ],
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
