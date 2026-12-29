# ngPAY Orbit — x402 + MCP agent payments (Stellar Testnet prototype)

> **Status, honestly:** testnet prototype. No real funds move. Settlement is
> either (a) **mock mode** — simulated, clearly labelled, used when no
> facilitator key is configured — or (b) **facilitator mode** — verified and
> settled on Stellar Testnet by the Built on Stellar x402 facilitator.
> Mainnet is refused in code. Web + Telegram parity is preserved: agents use
> the same `orbit-service` engine as the Web app and Telegram Bot/Mini App.
>
> ngPAY Orbit — money that routes itself. One link. Every destination.

## Why

An AI agent's autonomy usually ends where payment begins: no wallet, no card,
a paywall it cannot pass. x402 turns HTTP `402 Payment Required` into a
machine-native handshake. ngPAY adds the allocation layer on top: revenue
paid for an Orbit Link settles to the router contract and is attributed to
the link (its CAP-84 `W...` muxed address travels in challenge metadata and
the receipt), allocated **wallet / savings / spend** per the link's split —
income that
arrives already budgeted, for agents and humans alike. The policy vault is
the guardrail layer: caps, allowlists and a post-quantum guardian freeze
constrain delegated spending.

## Architecture

```
AI agent ──GET /api/x402/pay/1001──────────────► ngPAY (resource server)
         ◄──402 + PAYMENT-REQUIRED──────────────  exact scheme, stellar:testnet,
                                                    amount, USDC SAC, payTo = router,
                                                    extra: linkId + W... attribution
agent signs Soroban auth entry (transfer) ──────► retry + PAYMENT-SIGNATURE
ngPAY ──POST /verify, /settle──────────────────► Built on Stellar facilitator
                                                    (OpenZeppelin Relayer, testnet)
         ◄──resource + receipt (split, tx)──────  PAYMENT-RESPONSE header

AI agent ──MCP tools/list, tools/call──────────► /api/mcp (HTTP JSON-RPC)
         └─or stdio: npm run mcp                  or scripts/mcp-server.ts
              └─► mcp-tools ─► orbit-service ─► Soroban testnet contracts
```

## x402 endpoints

| Endpoint | Behaviour |
|---|---|
| `GET/POST /api/x402/resource?linkId=1001` | Paywalled demo resource; settles to router, attributed to the link if linkId given |
| `GET/POST /api/x402/pay/[linkId]` | Pay a specific Orbit Link via x402 |

- Unpaid request → `402` with `PAYMENT-REQUIRED` header (base64 x402 v2
  `PaymentRequired`: `exact` scheme, `stellar:testnet`, atomic amount,
  SEP-41 asset, `payTo`, `areFeesSponsored: true`).
- Paid retry carries `PAYMENT-SIGNATURE` (base64 `PaymentPayload` with the
  signed Soroban authorization entry, per the Stellar exact scheme).
- Server verifies + settles via the facilitator, replay-checks the proof
  (one proof = one delivery, `409 replay_rejected` on reuse), then returns
  the resource and a receipt: USD + NGN amount, wallet/savings/spend split,
  tx hash + explorer link (facilitator mode), in body and `PAYMENT-RESPONSE`.
- Guardrails run before settlement: caps, allowlist, confirm threshold
  (`x-human-confirmed: true` header above the threshold).

### Mock mode (default without a key)

`PAYMENT-SIGNATURE` = base64 JSON
`{"mock":true,"payer":"G...","amount":"<atomic>","payTo":"<from 402>","nonce":"unique"}`.
Receipts say `mode:"mock"`, `txHash:null`. Mock mode exists for local
development and tests; it must never be presented as settlement.

### Facilitator mode

Set server-only env (never commit keys):

```bash
X402_MODE=facilitator
X402_FACILITATOR_URL=https://channels.openzeppelin.com/x402/testnet
X402_FACILITATOR_API_KEY=...        # testnet key: channels.openzeppelin.com/testnet/gen
X402_PRICE_USD=0.10
# X402_ASSET_CONTRACT_ID=...        # defaults to testnet USDC SAC
```

Settlement design (fixed 2026-12-30 after live testing): `payTo` is always
the router contract `C...` address. Settling directly to a link's CAP-84
`W...` muxed address was rejected by the facilitator's event validation
(`invalid_exact_stellar_payload_event_not_transfer`) — a SAC transfer to a
muxed contract does not emit the plain transfer event the facilitator
expects. Link payments therefore settle to the router and carry attribution:
`extra.ngpayLinkId`, `extra.ngpayLinkAddress` (the link's `W...` address)
and `extra.ngpaySettlement: "router_attributed_to_link"` in the challenge,
mirrored in the receipt (`linkId`, `linkAddress`, `settledTo`, `settlement`).

Remaining gap, stated plainly: the router's auto-split executes in
`deposit_muxed`. Until settlement targets a `deposit_muxed` invocation, the
receipt split is the link's configured allocation of the settled amount,
not an executed on-chain split. Closing this gap is the mainnet-path
contract decision.

## MCP server

Tools: `fx_guard_status`, `quote_fx`, `list_links`, `get_link`,
`create_payment_link`, `pay_link`, `get_balance`, `inspect_vault`,
`set_budget` (validated proposal only — a human executes in Web/Telegram).

Stdio (local agents):

```bash
npm run mcp
```

Claude Desktop / Cursor config snippet:

```json
{
  "mcpServers": {
    "ngpay-orbit": {
      "command": "npm",
      "args": ["run", "--silent", "mcp"],
      "cwd": "/path/to/ngPAY",
      "env": {
        "AGENT_MAX_PER_CALL_USD": "5",
        "AGENT_MAX_DAILY_USD": "25",
        "AGENT_CONFIRM_THRESHOLD_USD": "1"
      }
    }
  }
}
```

HTTP: `POST /api/mcp` with JSON-RPC 2.0 (`initialize`, `tools/list`,
`tools/call`); `GET /api/mcp` returns server info. Note: the HTTP endpoint
is unauthenticated in this prototype — do not expose value-moving tools
publicly without auth + rate limiting (owner decision).

Implementation note: the MCP JSON-RPC layer is hand-rolled (no new
dependency) to keep the prototype auditable; migrating to the official
`@modelcontextprotocol/server` SDK is a drop-in follow-up.

## Guardrails (env-configured, testnet-enforced)

| Env | Default | Meaning |
|---|---|---|
| `AGENT_MAX_PER_CALL_USD` | 5 | Hard per-call cap for agent payments |
| `AGENT_MAX_DAILY_USD` | 25 | Daily cap (in-process ledger; resets on restart) |
| `AGENT_CONFIRM_THRESHOLD_USD` | 1 | Above this, `humanConfirmed` is required |
| `AGENT_MAX_BUDGET_PROPOSAL_USD` | 10000 | Ceiling for `set_budget` proposals (proposal-only; separate from payment caps) |
| `AGENT_ALLOWLIST_LINK_IDS` | (any) | Comma-separated link ids agents may pay |
| `AGENT_ALLOWLIST_RECIPIENTS` | (any) | Comma-separated recipient addresses |

Testnet-only is enforced in code: mainnet network config or a non-testnet
facilitator URL is refused. Demo-signer actions are ephemeral testnet
accounts, labelled in every result. No secret keys in code or logs; the
facilitator key is server-only env.

**Security model: AI proposes, policy constrains, human owns.** The model
never holds keys and cannot bypass caps; the policy vault constrains
delegated spending on-chain; a human approves above the threshold and owns
the accounts.

## Tests

```bash
npm run test:agent   # 402 challenge, caps, replay, split conservation,
                     # mock verify, facilitator client (injected fetch)
```

## Mainnet path (owner decisions)

1. Facilitator registration/keys for mainnet; asset choice (USDC vs XLM).
2. `deposit_muxed` settlement invocation for executed on-chain split (today: router settlement + link attribution).
3. Durable spend ledger + replay store (current ones are in-process).
4. MCP HTTP auth, rate limiting, hosting.
5. Cap defaults and confirm thresholds for real money; compliance review.

## References

- Built on Stellar x402 Facilitator: https://developers.stellar.org/docs/build/agentic-payments/x402/built-on-stellar
- x402 exact scheme on Stellar: https://github.com/coinbase/x402/blob/HEAD/specs/schemes/exact/scheme_exact_stellar.md
- MCP TypeScript SDK: https://ts.sdk.modelcontextprotocol.io/v2/get-started/first-server.html
