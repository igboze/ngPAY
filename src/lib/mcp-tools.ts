/**
 * ngPAY Orbit MCP tools (Stellar Testnet prototype).
 *
 * Exposes Orbit to AI agents over MCP (stdio via scripts/mcp-server.ts, or
 * JSON-RPC over HTTP at /api/mcp). All tools call orbit-service, the single
 * source of truth shared with Web + Telegram.
 *
 * Guardrails: testnet only, per-call/daily USD caps, allowlists, and a
 * human-confirmation threshold on value-moving tools. AI proposes, policy
 * constrains, human owns. Demo-signer actions are testnet-only and labelled.
 */
import {
  checkBudgetProposalGuardrails,
  confirmAgentPayment,
  GuardrailError,
  humanError,
  loadAgentPaymentConfig,
  releaseAgentPayment,
  reserveAgentPayment,
  validateQuoteFxInput,
} from "./agent-payments";
import {
  assertDemoPayerCanPayLink,
  getAccountBalances,
  getOracleSnapshot,
  getRouterLinkById,
  getRouterState,
  getVaultState,
  runRouterDemoPayExistingLink,
  runRouterDemoSplit,
  serializeBigInts,
} from "./orbit-service";
import { STELLAR_CONFIG } from "./stellar-config";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });
const bool = (description: string) => ({ type: "boolean", description });

function splitBps(args: Record<string, unknown>) {
  const walletPct = Number(args.splitWalletPct ?? 60);
  const savingsPct = Number(args.splitSavingsPct ?? 25);
  if (
    !Number.isFinite(walletPct) || !Number.isFinite(savingsPct) ||
    walletPct < 0 || walletPct > 100 || savingsPct < 0 || savingsPct > 100 ||
    walletPct + savingsPct > 100
  ) {
    throw new GuardrailError(
      "invalid_split",
      "Split percentages must each be between 0 and 100 and sum to at most 100 (spend takes the remainder). Nothing was created."
    );
  }
  const wallet = Math.round(walletPct * 100);
  const savings = Math.round(savingsPct * 100);
  const spend = 10_000 - wallet - savings;
  return { wallet, savings, spend };
}

/**
 * Amounts are never silently clamped: an out-of-range amount is refused
 * with the exact range, so an agent (and the human approving it) always
 * knows the amount that would actually execute.
 */
export function requireAmountInRange(
  value: unknown,
  field: string,
  min: number,
  max: number,
  unit: string
): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < min || amount > max) {
    throw new GuardrailError(
      "amount_out_of_range",
      `${field} must be between ${min} and ${max} ${unit} (got ${String(value)}). The amount was not adjusted and nothing was sent — re-call with an amount in range.`
    );
  }
  return amount;
}

/** Error codes whose messages are written by us, in plain language, and
 * are safe to return verbatim. Everything else (contract HostError,
 * RPC, simulation dumps) is replaced with a generic message. */
const SAFE_ERROR_CODES = new Set([
  "amount_out_of_range",
  "invalid_split",
  "invalid_amount",
  "link_inactive",
  "link_asset_usdc_unsupported",
  "link_asset_unsupported",
  "link_not_found",
  "invalid_address",
]);

export function sanitizeMcpError(err: unknown): { error: string; code: string } {
  if (err instanceof GuardrailError) {
    return { error: err.message, code: err.code };
  }
  const code = (err as { code?: unknown })?.code;
  if (
    typeof code === "string" &&
    SAFE_ERROR_CODES.has(code) &&
    err instanceof Error &&
    !/hosterror|error\(contract/i.test(err.message)
  ) {
    return { error: err.message, code };
  }
  return humanError(err);
}

function linkNotFoundOrRethrow(err: unknown, linkId: string): never {
  const text = err instanceof Error ? err.message : String(err);
  if (/error\(contract, #3\)|linknotfound|link_not_found/i.test(text)) {
    throw new GuardrailError(
      "link_not_found",
      `Payment link #${linkId} doesn't exist. Check the link id and try again. Nothing was sent.`
    );
  }
  throw err;
}

export const MCP_TOOLS: McpTool[] = [
  {
    name: "fx_guard_status",
    description:
      "Get live dual-oracle FX guard status on Stellar Testnet: USD/NGN rate, XLM/USD, and oracle spread. Read-only. Use before quoting or paying.",
    inputSchema: obj({}),
    handler: async () => {
      const o = await getOracleSnapshot();
      return {
        network: "stellar:testnet",
        ngnPerUsd: o.fx.ngnPerUsd,
        xlmUsd: o.crypto.xlmUsd,
        xlmSpreadBps: o.guardedOnChain.xlmGuard?.spread_bps ?? null,
        fetchedAt: new Date(o.fetchedAt).toISOString(),
        // Freshness (bug M6): verdict + ages so agents never quote
        // from a stale guard/fallback rate unknowingly.
        freshness: o.freshness,
        ngnSource: o.fx.source,
        ngnIsFallback: o.fx.isFallback,
        ngnAgeSeconds: o.fx.ageSeconds,
        guardAgeSeconds: o.guardedOnChain.xlmGuard?.ageSeconds ?? null,
        guardStale: o.guardedOnChain.xlmGuard?.stale ?? true,
      };
    },
  },
  {
    name: "quote_fx",
    description:
      "Quote a conversion between NGN, USD and XLM at the guarded testnet rate. Read-only; amounts include fiat equivalents.",
    inputSchema: obj(
      {
        amount: num("Amount to convert"),
        from: { type: "string", enum: ["NGN", "USD", "XLM"], description: "Source currency" },
      },
      ["amount", "from"]
    ),
    handler: async (args) => {
      const { amount, from } = validateQuoteFxInput(args);
      const o = await getOracleSnapshot();
      if (!o.freshness.quoteUsable) {
        throw new Error(
          `Rates are too old to quote from right now (${o.freshness.reasons.join(" ")}). Try again shortly; no funds moved.`
        );
      }
      const usd =
        from === "USD" ? amount : from === "NGN" ? amount / o.fx.ngnPerUsd : amount * (o.crypto.xlmUsd || 0);
      return {
        network: "stellar:testnet",
        input: { amount, from },
        usd: Number(usd.toFixed(2)),
        ngn: Math.round(usd * o.fx.ngnPerUsd),
        xlm: o.crypto.xlmUsd ? Number((usd / o.crypto.xlmUsd).toFixed(4)) : null,
        rateNgnPerUsd: o.fx.ngnPerUsd,
        freshness: {
          verdict: o.freshness.verdict,
          degraded: o.freshness.degraded,
          ngnIsFallback: o.freshness.ngnIsFallback,
          ngnAgeSeconds: o.fx.ageSeconds,
          message: o.freshness.consumerMessage,
        },
      };
    },
  },
  {
    name: "list_links",
    description:
      "List recent Orbit payment links on Stellar Testnet with split configuration and muxed W... addresses. Read-only.",
    inputSchema: obj({ owner: str("Optional owner G... address to filter by") }),
    handler: async (args) => {
      const state = await getRouterState({
        owner: typeof args.owner === "string" ? args.owner : undefined,
      });
      return serializeBigInts({
        network: "stellar:testnet",
        stats: state.stats,
        links: state.links,
      });
    },
  },
  {
    name: "get_link",
    description:
      "Inspect one Orbit Link by id: title, target, funded amount, wallet/savings/spend split, W... muxed payment address. Read-only.",
    inputSchema: obj({ linkId: str("Orbit Link id, e.g. 1001") }, ["linkId"]),
    handler: async (args) => {
      const data = await getRouterLinkById(String(args.linkId)).catch(
        (err) => linkNotFoundOrRethrow(err, String(args.linkId))
      );
      const { qrDataUrl: _qr, ...rest } = data;
      return serializeBigInts({ network: "stellar:testnet", ...rest });
    },
  },
  {
    name: "create_payment_link",
    description:
      "Create a testnet Orbit payment link and make a first auto-split deposit with the testnet demo signer (no real funds). Split defaults to 60% wallet / 25% savings / 15% spend. Value-moving on testnet only; subject to agent caps.",
    inputSchema: obj(
      {
        title: str("What the payment is for, e.g. 'Lagos design invoice'"),
        depositXlm: num("First deposit in testnet XLM (1-500)"),
        splitWalletPct: num("Wallet percentage (default 60)"),
        splitSavingsPct: num("Savings percentage (default 25); spend takes the remainder"),
        humanConfirmed: bool("True only if a human approved this exact action"),
      },
      ["title", "depositXlm"]
    ),
    handler: async (args) => {
      const cfg = loadAgentPaymentConfig();
      const depositXlm = requireAmountInRange(
        args.depositXlm, "depositXlm", 1, 500, "testnet XLM"
      );
      const o = await getOracleSnapshot();
      const amountUsd = depositXlm * (o.crypto.xlmUsd || 0);
      const bps = splitBps(args);
      // Reserve daily-cap headroom before moving value; confirm on
      // success, release on failure (holds expire if the process dies).
      const reserved = await reserveAgentPayment(cfg, {
        amountUsd,
        humanConfirmed: args.humanConfirmed === true,
      });
      if (!reserved.ok) throw new Error(reserved.error);
      let result;
      try {
        result = await runRouterDemoSplit({
          title: String(args.title).slice(0, 60),
          mode: "FreelancerInvoice",
          depositXlm,
          splitWalletBps: bps.wallet,
          splitYieldBps: bps.savings,
          splitSpendBps: bps.spend,
        });
      } catch (err) {
        await releaseAgentPayment(reserved.reservation);
        throw err;
      }
      await confirmAgentPayment(reserved.reservation);
      return serializeBigInts({
        network: "stellar:testnet",
        signer: "testnet demo signer (ephemeral, no real funds)",
        amountUsd: Number(amountUsd.toFixed(2)),
        ...result,
        // First deposit is a direct deposit_muxed invocation: split is
        // executed on-chain in that tx, not allocation-only.
        settlement: "executed_split",
        settlementMethod: "deposit_muxed",
      });
    },
  },
  {
    name: "pay_link",
    description:
      "Pay an existing XLM Orbit Link on Stellar Testnet with the demo signer; payment auto-splits wallet/savings/spend. Guarded: per-call/daily caps, allowlist, and human confirmation above the threshold. No real funds. Links that take dollars (USDC) are refused before anything moves: the demo payer only holds test XLM, so it cannot pay a USDC link in XLM.",
    inputSchema: obj(
      {
        linkId: str("Orbit Link id, e.g. 1001"),
        amountXlm: num("Amount in testnet XLM (1-500). Only XLM links can be paid this way; USDC links are refused."),
        humanConfirmed: bool("True only if a human approved this exact payment"),
      },
      ["linkId", "amountXlm"]
    ),
    handler: async (args) => {
      const cfg = loadAgentPaymentConfig();
      const amountXlm = requireAmountInRange(
        args.amountXlm, "amountXlm", 1, 500, "testnet XLM"
      );
      // Branch on the link's real asset BEFORE reserving cap headroom
      // or confirming anything: a USDC link paid "in XLM" reverts
      // on-chain, and the ephemeral demo payer holds no USDC to pay
      // it properly, so refuse honestly up front.
      const linkData = await getRouterLinkById(String(args.linkId)).catch(
        (err) => linkNotFoundOrRethrow(err, String(args.linkId))
      );
      assertDemoPayerCanPayLink(
        linkData.link as Record<string, unknown>,
        String(args.linkId)
      );
      const o = await getOracleSnapshot();
      const amountUsd = amountXlm * (o.crypto.xlmUsd || 0);
      // Reserve daily-cap headroom before moving value; confirm on
      // success, release on failure (holds expire if the process dies).
      const reserved = await reserveAgentPayment(cfg, {
        amountUsd,
        linkId: String(args.linkId),
        humanConfirmed: args.humanConfirmed === true,
      });
      if (!reserved.ok) throw new Error(reserved.error);
      let result;
      try {
        result = await runRouterDemoPayExistingLink({
          linkId: String(args.linkId),
          amountXlm,
        });
      } catch (err) {
        await releaseAgentPayment(reserved.reservation);
        throw err;
      }
      await confirmAgentPayment(reserved.reservation);
      return serializeBigInts({
        network: "stellar:testnet",
        signer: "testnet demo signer (ephemeral, no real funds)",
        amountUsd: Number(amountUsd.toFixed(2)),
        amountNgn: Math.round(amountUsd * o.fx.ngnPerUsd),
        ...result,
        // pay_link does not settle via the x402 handler: it invokes the
        // router's deposit_muxed directly, so the split is executed
        // on-chain in the same tx (see docs/x402-mcp.md, executed split).
        settlement: "executed_split",
        settlementMethod: "deposit_muxed",
      });
    },
  },
  {
    name: "get_balance",
    description:
      "Check a Stellar Testnet account balance (XLM and USDC) with USD/NGN equivalents. Read-only.",
    inputSchema: obj({ address: str("Stellar G... address") }, ["address"]),
    handler: async (args) => {
      const address = String(args.address);
      if (!address.startsWith("G") || address.length !== 56) {
        throw new GuardrailError(
          "invalid_address",
          "Address must be a 56-character Stellar G... address."
        );
      }
      const [bal, o] = await Promise.all([
        getAccountBalances(address),
        getOracleSnapshot(),
      ]);
      const usd = bal.xlm * (o.crypto.xlmUsd || 0) + bal.usdc;
      return {
        network: "stellar:testnet",
        address,
        funded: bal.funded,
        xlm: bal.xlm,
        usdc: bal.usdc,
        usdEquivalent: Number(usd.toFixed(2)),
        ngnEquivalent: Math.round(usd * o.fx.ngnPerUsd),
      };
    },
  },
  {
    name: "inspect_vault",
    description:
      "Inspect an Orbit policy vault (family/team budget): rolling cap, remaining balance, merchant allowlist, post-quantum guardian status. Read-only. This vault is the guardrail layer for delegated spending.",
    inputSchema: obj({
      sponsor: str("Sponsor G... address"),
      beneficiary: str("Beneficiary G... address"),
    }),
    handler: async (args) => {
      const state = await getVaultState({
        sponsor: typeof args.sponsor === "string" ? args.sponsor : undefined,
        beneficiary:
          typeof args.beneficiary === "string" ? args.beneficiary : undefined,
      });
      return serializeBigInts({ network: "stellar:testnet", ...state });
    },
  },
  {
    name: "set_budget",
    description:
      "Propose a family/team budget policy (weekly cap in USD). Prototype: returns a validated proposal for human approval; it does not move funds or create the on-chain allowance until a human confirms in Web/Telegram. AI proposes, human owns.",
    inputSchema: obj(
      {
        beneficiary: str("Beneficiary G... address"),
        weeklyCapUsd: num("Weekly spending cap in USD"),
        humanConfirmed: bool("True only if a human approved this exact budget"),
      },
      ["beneficiary", "weeklyCapUsd"]
    ),
    handler: async (args) => {
      const cfg = loadAgentPaymentConfig();
      checkBudgetProposalGuardrails(cfg, {
        amountUsd: Number(args.weeklyCapUsd),
        recipient: String(args.beneficiary),
        humanConfirmed: args.humanConfirmed === true,
      });
      return {
        network: "stellar:testnet",
        status: "proposal_validated_awaiting_human_execution",
        beneficiary: String(args.beneficiary),
        weeklyCapUsd: Number(args.weeklyCapUsd),
        proposalCeilingUsd: cfg.maxBudgetProposalUsd,
        vaultContract: STELLAR_CONFIG.contracts.policyVault,
        nextStep:
          "A human creates the allowance in the Web app or Telegram Mini App (full parity); the policy vault then enforces the cap on-chain.",
      };
    },
  },
];

export async function callMcpTool(
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            error: `Unknown tool '${name}'. Available: ${MCP_TOOLS.map((t) => t.name).join(", ")}`,
            code: "unknown_tool",
          }),
        },
      ],
    };
  }
  try {
    const result = await tool.handler(args || {});
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  } catch (err) {
    // Only our own plain-language, coded messages are returned
    // verbatim. Raw contract/RPC errors (e.g. Soroban HostError dumps)
    // are replaced with a generic message — they leak internals and
    // tell the caller nothing actionable.
    const { error, code } = sanitizeMcpError(err);
    return {
      isError: true,
      content: [{ type: "text", text: JSON.stringify({ error, code }) }],
    };
  }
}

/** Minimal MCP JSON-RPC dispatcher (initialize / ping / tools/list / tools/call). */
export async function handleMcpJsonRpc(msg: {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}): Promise<Record<string, unknown> | null> {
  const { id, method, params } = msg || {};
  if (method === "notifications/initialized" || method?.startsWith("notifications/")) {
    return null;
  }
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
  const fail = (code: number, message: string) => ({
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message },
  });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: (params?.protocolVersion as string) || "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "ngpay-orbit", version: "0.1.0-testnet" },
        instructions:
          "ngPAY Orbit on Stellar Testnet (prototype, no real funds). Money that routes itself: payment links auto-split wallet/savings/spend. Value-moving tools are capped and may require human confirmation. Web + Telegram parity.",
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: MCP_TOOLS.map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema,
        })),
      });
    case "tools/call": {
      const name = String(params?.name || "");
      const args = (params?.arguments as Record<string, unknown>) || {};
      return reply(await callMcpTool(name, args));
    }
    default:
      return fail(-32601, `Method not found: ${method || "(missing)"}`);
  }
}
