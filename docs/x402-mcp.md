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
AI agent ──GET /api/x402/pay/1002──────────────► ngPAY (resource server)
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
| `GET/POST /api/x402/resource` | Paywalled demo resource; defaults to seeded USDC link 1002 so the sweep can execute. `?linkId=` overrides |
| `GET/POST /api/x402/pay/[linkId]` | Pay a specific Orbit Link via x402 |

- Unpaid request → `402` with `PAYMENT-REQUIRED` header (base64 x402 v2
  `PaymentRequired`: `exact` scheme, `stellar:testnet`, atomic amount,
  SEP-41 asset, `payTo`, `areFeesSponsored: true`).
- Paid retry carries `PAYMENT-SIGNATURE` (base64 `PaymentPayload` with the
  signed Soroban authorization entry, per the Stellar exact scheme).
- Server reserves cap headroom + the proof in the agent store (one
  proof = one delivery, `409 replay_rejected` on reuse), verifies +
  settles via the facilitator, confirms the reservation (releases it on
  any settlement failure), then returns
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

### Executed split (sweep_settlement) — proven on Testnet, app deploy pending

**Proven on Stellar Testnet 2026-12-30:** sweep-capable router `CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP` deployed ([deploy tx](https://stellar.expert/explorer/testnet/tx/4fbbf295dad2830e03e8130ce0db775029cb5fdc4a55721b1e2c24e7ff3b4b9b)), `set_settler` called immediately, seeded link 1001 recreated (60/25/15, XLM SAC). A 10 XLM settlement transfer into the router ([tx](https://stellar.expert/explorer/testnet/tx/8d9e3922251e73948747373c55bdabb7fc50d3f4bdb0e06d0d26cf957b0efecc)) was swept by `sweep_settlement` ([tx](https://stellar.expert/explorer/testnet/tx/d1efb06dbbf1cf95d4660a054ba5832ca19935481fa11b6d5db4550f9d7ecd26)): destination balances moved exactly +6 / +2.5 / +1.5 XLM, router returned to 0, and replaying the same `settlement_ref` was rejected on-chain (contract error #10). **USDC path proven 2026-12-30:** x402 settles USDC, so an XLM-asset link can never sweep an x402 payment (contract `AssetMismatch`, plus destinations need USDC trustlines). Seeded link **1002** ("Lagos Freelance USDC", 60/25/15, USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, destinations `GATRDGJZBVX3F5C7HV2OECIOO2EBQF7XZU7GC75H2VETMFY3D4IL7W7T` / `GCQYST7K7IQ4ACGL6KHFQMNNAQXRKTXIDHXEAM6FJF7HF3JNO57QTZEM` / `GC4ASWAA6FNCXZEAL5RSJ3RETPCBF6XJS7PEDT6N2C7IMRP7KAXN3VJN`, all USDC-trustlined; register tx [89f8767b](https://stellar.expert/explorer/testnet/tx/89f8767b18d735609e770a94f14955b9b2b9ac9d752fd3ec4c4df392a3ea929a)) was proven end-to-end: 1 USDC settled into the router ([tx](https://stellar.expert/explorer/testnet/tx/fa783e19225c16c4cc55d9c98777c72be2602a5d1e2da8cd9851e243b22b34a5)), then `sweep_settlement` ([tx](https://stellar.expert/explorer/testnet/tx/22674c12586bc3540cafdbcf8e41af3341fcc536dedffcb2222244f3e45a9302)) moved destination USDC balances 0 → 0.60 / 0.25 / 0.15. Link creation now supports asset choice (`asset: "USDC" | "XLM"` in `/api/tx` `router_register_link`, USDC default in the create UI) and refuses USDC links whose destinations lack USDC trustlines. Seeded destinations are Testnet demo custody only. What remains for the deployed app: `NGPAY_SETTLER_SECRET` set on the Worker (must match on-chain settler) + deploy; receipts stay allocation-only until a sweep confirms.

The allocation-only gap above is closed in code by a settler-authorized
sweep, and is live **only** when all three are true: (1) the router contract
with `sweep_settlement` is deployed, (2) `set_settler` has been called on
it, and (3) the server has `NGPAY_SETTLER_SECRET` set. Until then receipts
stay allocation-only and say so (`executedSplit.reason`). Do not claim
executed split in any surface before a confirmed sweep tx exists.

How it works:

1. Facilitator settles the exact transfer to the router `C...` address, as
   above. Funds sit in the router; `route_deposit` cannot move them (it
   pulls from the payer).
2. The server (`src/lib/executed-split.ts`) derives
   `settlement_ref = sha256("ngpay-orbit:sweep:v1:<router>:<linkId>:<asset>:<amountAtomic>:<settlementTxHash>")`
   and invokes `ngpay_router.sweep_settlement(settler, link_id, asset,
   amount, settlement_ref)` signed by the settler key.
3. The contract checks the caller is the configured settler, the link is
   active, and the asset matches the link; records `settlement_ref`
   permanently (replay → `SettlementAlreadySwept`, error #10, no
   double-pay); transfers from its own balance to owner wallet / yield
   vault / spend sink per the link's bps (exact conservation, remainder to
   wallet); updates funded/contributions/stats; emits `SettlementSwept`.
   The amount is naturally capped by the router's token balance — an
   over-balance sweep reverts whole, including the idempotency record, so
   it stays retryable.
4. The receipt claims `settlement: "executed_split"` **only** when the
   sweep tx is confirmed, and then shows the contract's breakdown plus
   `executedSplit.sweepTxHash` / explorer URL. Mock mode never claims
   executed. A failed or unconfirmed sweep keeps allocation wording with
   `executedSplit.reason` (`settler_not_configured`, `sweep_failed`,
   `sweep_unconfirmed`, `already_swept`, `mainnet_refused`, …) and never
   blocks delivery of the already-paid resource.

Trust model, plainly: the contract cannot verify the facilitator
settlement, so the settler key is trusted to sweep only amounts that really
settled, to the right link. Blast radius is bounded — swept funds can only
go to the link's configured destinations, never to the settler — but the
settler secret is a hot server key: testnet only, refused on mainnet
config, never logged or committed. `set_settler(caller, settler)` is
one-time initialization (first caller wins; there is no constructor admin)
and afterwards only the current settler can rotate it — so call it
immediately after deploying the new router, before announcing the contract
id. The settler account needs testnet XLM for sweep fees. The link being
paid must also be registered with the same asset the x402 challenge settles
in (testnet USDC SAC by default) — a link registered with a different asset
(e.g. the XLM SAC used by the demo `deposit_muxed` flow) will sweep-fail
with `AssetMismatch` and the receipt will honestly stay allocation-only.
Known limit: the on-chain idempotency record uses the same 90-day
persistent-TTL bump as link records; a mainnet version needs a
max-TTL/archival-renewal strategy so replay protection cannot lapse.

- **Mismatched-asset rescue (`action: "rescue"`):** a settlement
  attributed to a link whose registered asset differs from the settled
  asset (known case: 0.10 USDC, tx `84abe7a2…883c`, attributed to
  XLM-asset link 1001) cannot sweep against that link
  (`AssetMismatch`). Rescue reuses the existing settler-authorized,
  idempotent `sweep_settlement` — no contract change, no router
  redeploy — aimed at a destination link whose asset matches (USDC
  link 1002). The settlementRef is derived server-side from the
  ORIGINAL binding (tx + original link + asset + amount + router);
  both links are verified on-chain first (real mismatch, destination
  match, both active); funds only land in the destination link's
  configured split destinations. Dual authorization: admin Bearer key
  + settler secret. Already-rescued is terminal. Prevention: the x402
  handler now refuses link payments whose link asset differs from the
  settlement asset with `422 link_asset_mismatch` BEFORE the 402
  challenge, so no money moves. Simulation of the known stranded
  rescue (settler `GA4ZB6TC…PIA6`, ref `d452b4f6…f4c3a`) succeeds:
  600000/250000/150000. Status: built, pending merge/deploy; the
  stranded 0.10 USDC executes only via the deployed endpoint.

Setup (owner, Windows PowerShell in the repo folder; names only here —
values go in secret stores, never in git):

```powershell
npx wrangler secret put NGPAY_SETTLER_SECRET --name ngpay-orbit
# If the router is redeployed, also point the app at the new contract id:
# NEXT_PUBLIC_NGPAY_ROUTER_CONTRACT_ID=<new C... id>  (then redeploy)
```

MCP note: `pay_link` (and `create_payment_link`'s first deposit) do not
settle via the x402 handler — they invoke `deposit_muxed` directly, so
their split is already executed on-chain in that tx and their results say
`settlement: "executed_split"`, `settlementMethod: "deposit_muxed"`.

### Sweep recovery (stranded settlements)

A settled payment whose sweep fails, is unconfirmed, or cannot run yet
(`NGPAY_SETTLER_SECRET` unset) leaves the amount sitting in the router.
That state is now persisted and retryable instead of living only in
receipt wording (`src/lib/sweep-recovery.ts`):

- **Record:** one per settlement, keyed by the idempotent
  `settlementRef`, stored in the same `AGENT_STORE` KV binding as
  replay/spend state (`sweep-recovery:<ref>` keys). Without the KV
  binding it falls back to in-process memory with a loud warning —
  receipts and the admin endpoint label this (`storeKind: "memory"`,
  `durable: false`); memory records reset on restart and are **not**
  durable. Pending records have no TTL (stranded funds must not silently
  expire); terminal records self-clean after 90 days.
- **Lifecycle:** `pending` → `recovered` (sweep tx confirmed, breakdown
  stored) or `already_swept` (contract error #10 — the ref was swept
  before; a terminal success state, not an error). Terminal states never
  regress, and a ref's link/asset/amount/router binding is immutable:
  conflicting parameters for an existing ref are refused (`409`), never
  overwritten. The x402 handler records pending on
  `settler_not_configured` / `sweep_failed` / `sweep_unconfirmed` after
  settlement (deriving the ref itself when the settler is unconfigured)
  and marks recovered/already_swept on success. Mock mode, no-link, and
  missing-settlement-tx results record nothing — there is no sweepable
  stranded settlement to track. Recording never blocks delivery.
- **Retry safety:** every retry reuses the **same** `settlementRef`, so
  the contract's idempotency record makes double-pay impossible;
  concurrent retries resolve to one sweep plus `already_swept` for the
  rest. Config refusals (settler unset, mainnet) leave the record
  pending and do not consume an attempt.
- **Automatic retry (bounded):** after a paid x402 request's own sweep
  handling, the handler opportunistically retries at most **one** older
  pending record — oldest first, 60s cooldown since its last attempt,
  max 10 auto attempts (a permanently failing record must not burn a
  sweep on every payment), only when the settler is configured. Failure
  never affects the current request; the honest cost is added latency on
  that request when a retry reaches the invoker, which is why unpaid
  `402` challenges never trigger it. Disable with
  `SWEEP_RECOVERY_AUTO_RETRY=false`. The admin endpoint below is the
  primary, operator-driven path; auto-retry is opportunistic healing.
- **Admin endpoint (operator only, never public):**
  `GET /api/admin/sweep-recovery?status=pending|recovered|already_swept|all`
  lists records + counts + store durability;
  `POST /api/admin/sweep-recovery` with
  `{"action":"retry","settlementRef":"…"}` retries one stored record,
  `{"action":"retry_all","limit":5}` retries the oldest pending
  (limit capped at 10, sequential),
  `{"action":"recover","settlementRef":"…","linkId":"1002","asset":"C…","amountAtomic":"1000000","settlementTxHash":"…"}`
  recovers with explicit parameters (for settlements that predate record
  persistence: records the binding, then retries), and
  `{"action":"record", …same params}` persists a pending record without
  sweeping yet. Auth is `Authorization: Bearer <NGPAY_ADMIN_API_KEY>` —
  a dedicated key, **fail-closed**: unset → `503
  admin_auth_not_configured` for every request, wrong → `401`. There is
  no public-reads opt-in. Rate limited per IP/key
  (`ADMIN_RATE_LIMIT_PER_MINUTE`, default 30). Authorized well-formed
  requests return `200` with the outcome in the body (`executed`,
  `terminal`, `reason`, record) — including `settler_not_configured`,
  where the record stays pending; validation → `400`, unknown ref →
  `404`, binding conflict → `409`.

Setup (owner, Windows PowerShell in the repo folder; values go in secret
stores, never in git):

```powershell
npx wrangler secret put NGPAY_ADMIN_API_KEY --name ngpay-orbit
npx wrangler secret put NGPAY_SETTLER_SECRET --name ngpay-orbit
npm run deploy:vinext
```

`NGPAY_SETTLER_SECRET` must be the secret matching the on-chain settler
`GA4ZB6TCQ7EPWYKIWWFFEHGTIIWTLO5EG775QDJ7OULMUAEYDYWCPIA6`; recovery
executes only after deploy, through that Worker secret. Pick a long
random admin key, distinct from `MCP_API_KEY` and the settler secret.

#### Known stranded settlement (recover after deploy)

One settlement predates record persistence, so it exists on-chain and in
this document only — no production record is seeded for it. Recover it
with explicit parameters once the endpoint is deployed with both secrets
set:

- Settlement tx `0550ffcadc44468e949da792d2633128d4a905e8caf005991066ff511904fd1d`
  (0.10 USDC into router `CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP`)
- `settlementRef` `d7fe0a3e2a0d01310c04181273ecd0accfe95e5a76c8b5d7f49947c85d75d590`
  (exactly the deterministic derivation for this settlement)
- Link `1002`, asset USDC SAC
  `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`,
  amount `1000000` atomic (0.10 USDC)
- Simulated against Stellar Testnet RPC 2026-12-30 (simulation only,
  nothing signed or submitted; source = settler
  `GA4ZB6TCQ7EPWYKIWWFFEHGTIIWTLO5EG775QDJ7OULMUAEYDYWCPIA6`, latest
  ledger `6522848`): `sweep_settlement` simulation **succeeded** with
  breakdown wallet `600000` / savings `250000` / spend `150000` atomic,
  one auth entry (settler signature required at submission). The router's
  USDC balance at simulation time was `2000000` atomic (0.20 USDC) —
  more than this one settlement — so reconcile for other stranded
  settlements before and after recovering this one; do not assume this
  record is the only stranded amount.

Recovery call (Windows PowerShell; paste your admin key at the prompt):

```powershell
$adminKey = Read-Host "NGPAY_ADMIN_API_KEY"
curl.exe -X POST "https://ngpay-orbit.igbozeigboze.workers.dev/api/admin/sweep-recovery" -H "Authorization: Bearer $adminKey" -H "content-type: application/json" -d '{"action":"recover","settlementRef":"d7fe0a3e2a0d01310c04181273ecd0accfe95e5a76c8b5d7f49947c85d75d590","linkId":"1002","asset":"CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA","amountAtomic":"1000000","settlementTxHash":"0550ffcadc44468e949da792d2633128d4a905e8caf005991066ff511904fd1d"}'
curl.exe "https://ngpay-orbit.igbozeigboze.workers.dev/api/admin/sweep-recovery?status=all" -H "Authorization: Bearer $adminKey"
```

Success is `executed: true` with a sweep tx hash (or `terminal: true` /
`already_swept` if it was swept in the meantime — also success). Verify
the link destinations' USDC balances moved +0.06 / +0.025 / +0.015.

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
`tools/call`); `GET /api/mcp` returns server info.

**HTTP auth (hardened):** send `Authorization: Bearer <MCP_API_KEY>`.
Write tools (`create_payment_link`, `pay_link`, `set_budget`) **fail
closed** — if `MCP_API_KEY` is unset on the server they refuse with
`503 mcp_auth_not_configured`. Read tools and discovery also require auth
by default; set `MCP_PUBLIC_READS=true` only if you deliberately want
unauthenticated reads (writes stay closed without the key). Stdio
(`npm run mcp`) is local-trust — same machine, same user — and does not
use the key. Both `/api/mcp` and `/api/x402/*` are rate limited per
IP/key (`429` + `Retry-After`) through the **global** limiter
(`src/lib/rate-limit.ts`): an atomic fixed-window counter in the
`AgentStoreDO` Durable Object (KV append-only fallback labelled,
in-process memory only as a degraded local fallback). Money/admin
endpoints fail closed (`503`) if no durable backend is bound on a
deployed host; public reads degrade to a per-isolate limiter. The
same limiter covers judge/pilot/admin/Telegram simulator/demo
endpoints; practice-money demos are additionally capped (25 test
XLM), testnet-only, and refuse cross-site browser calls.

Setup (Windows PowerShell, in the repo folder):

```powershell
npx wrangler secret put MCP_API_KEY --name ngpay-orbit
```

Pick a long random value; paste it at the prompt, never commit it.
Client example:

```bash
curl -X POST https://ngpay-orbit.igbozeigboze.workers.dev/api/mcp \
  -H "Authorization: Bearer <MCP_API_KEY>" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Implementation note: the MCP JSON-RPC layer is hand-rolled (no new
dependency) to keep the prototype auditable; migrating to the official
`@modelcontextprotocol/server` SDK is a drop-in follow-up.

## Guardrails (env-configured, testnet-enforced)

| Env | Default | Meaning |
|---|---|---|
| `AGENT_MAX_PER_CALL_USD` | 5 | Hard per-call cap for agent payments |
| `AGENT_MAX_DAILY_USD` | 25 | Daily cap (hard cap via AgentStoreDO; KV/memory fallback) |
| `MCP_API_KEY` | (unset = writes disabled) | Bearer key for MCP HTTP; server-only secret |
| `MCP_PUBLIC_READS` | false | Allow unauthenticated MCP read tools |
| `MCP_RATE_LIMIT_PER_MINUTE` | 60 | Per IP/key MCP HTTP limit (global DO/KV) |
| `X402_RATE_LIMIT_PER_MINUTE` | 30 | Per IP x402 limit (global DO/KV) |
| `AGENT_CONFIRM_THRESHOLD_USD` | 1 | Above this, `humanConfirmed` is required |
| `AGENT_MAX_BUDGET_PROPOSAL_USD` | 10000 | Ceiling for `set_budget` proposals (proposal-only; separate from payment caps) |
| `AGENT_ALLOWLIST_LINK_IDS` | (any) | Comma-separated link ids agents may pay |
| `AGENT_ALLOWLIST_RECIPIENTS` | (any) | Comma-separated recipient addresses |
| `NGPAY_SETTLER_SECRET` | (unset = allocation-only) | Server-only settler key (`S...`) for executed split sweep; testnet only, must match on-chain `set_settler` |
| `NEXT_PUBLIC_NGPAY_ROUTER_CONTRACT_ID` | deployed router | Router `C...` id; update when the sweep-capable router is redeployed |
| `NGPAY_ADMIN_API_KEY` | (unset = admin endpoint disabled) | Bearer key for `/api/admin/sweep-recovery`; server-only secret, fail-closed, never public |
| `ADMIN_RATE_LIMIT_PER_MINUTE` | 30 | Per IP/key admin endpoint limit (global DO/KV) |
| `SWEEP_RECOVERY_AUTO_RETRY` | true | Bounded opportunistic retry of oldest pending sweep on paid x402 requests; `false` disables |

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
                     # mock verify, facilitator client (injected fetch),
                     # reserve→confirm/release wiring; chains
                     # test:recovery so it cannot be skipped
npm run test:store   # reservation semantics + parallel-claim/spend
                     # concurrency on DO-simulated, KV and memory stores
npm run test:recovery # sweep-recovery lifecycle, admin auth fail-closed,
                     # retry success/failure/already-swept (injected invoker)
```

## Mainnet path (owner decisions)

1. Facilitator registration/keys for mainnet; asset choice (USDC vs XLM).
2. ~~Executed on-chain split~~ — implemented as settler-authorized
   `sweep_settlement` (see above); remaining work is operational: deploy
   the sweep-capable router, call `set_settler`, set
   `NGPAY_SETTLER_SECRET`, and prove a live sweep before claiming it.
   Mainnet would additionally need a custody design for the settler key
   (HSM/KMS, rotation, monitoring) — the current hot-key model is
   testnet-only.
3. ~~Durable spend ledger + replay store~~ — done: `AgentStoreDO`
   Durable Object for strict atomicity (see below), KV fallback.
   Live only after the first deploy carrying the DO export creates the
   namespace and the parallel-payment check above passes.
4. ~~MCP HTTP auth, rate limiting~~ — done (Bearer key, fail-closed
   writes, per-IP/key limits); hosting/domain remains.
5. Cap defaults and confirm thresholds for real money; compliance review.

## References

- Built on Stellar x402 Facilitator: https://developers.stellar.org/docs/build/agentic-payments/x402/built-on-stellar
- x402 exact scheme on Stellar: https://github.com/coinbase/x402/blob/HEAD/specs/schemes/exact/scheme_exact_stellar.md
- MCP TypeScript SDK: https://ts.sdk.modelcontextprotocol.io/v2/get-started/first-server.html


## Durable replay + spend store (Durable Object, KV fallback)

Replay claims and the daily spend ledger are arbitrated by the
**`AgentStoreDO` Durable Object** — one global instance serializes every
reserve/confirm/release across all Worker isolates and regions, so the
daily cap is a hard cap and one proof unlocks exactly one delivery, even
under parallel requests. Wiring:

- `worker/index.ts` is the Worker entry: it delegates fetch to
  `vinext/server/fetch-handler` (vinext's documented custom-worker
  pattern) and re-exports the DO class — a DO class must be exported
  from the entry module. It also stashes the request bindings
  (`globalThis.__env`, including the DO namespace from
  `ctx.exports.AgentStoreDO`) where route handlers can reach them.
- `cloudflare.config.ts` declares
  `exports: { AgentStoreDO: exports.durableObject({ storage: "sqlite" }) }`.
  **First deploy with this config creates the namespace** (the cf
  tooling generates the migration). Renaming the class afterwards
  requires a `state: "renamed"` export entry — do not rename casually.
- State machine: `src/lib/agent-store-core.ts` (synchronous, shared
  with the memory fallback); DO host: `worker/agent-store-do.ts`;
  client + backend selection: `src/lib/agent-store.ts`
  (Durable Object > KV > in-process memory).

Handlers reserve before settlement and confirm/release after
(`reserveAgentPayment` in `src/lib/agent-payments.ts`): x402 holds
daily-cap headroom + the payment proof, MCP `pay_link` /
`create_payment_link` hold cap headroom. A failed settlement releases
both — the proof is not burned and cap headroom is not eaten.
Unconfirmed holds expire after 10 minutes (>> settlement window).

Fallbacks, honestly labelled: if the DO namespace is unavailable, the
`AGENT_STORE` KV binding is used with reserve-then-confirm
(earliest-visible-wins, append-only spend entries). KV is eventually
consistent, so simultaneous cross-region requests could both pass
inside the propagation window — facilitator settlement remains the
final replay arbiter there. With neither binding, an in-process store
is used with a loud warning: local-dev only, resets on restart. The KV
binding also still serves pilot signups. One-time KV setup (Windows
PowerShell, in the repo folder):

```powershell
npx wrangler kv namespace create AGENT_STORE
```

Take the namespace id it prints and record it in your Cloudflare/wrangler
configuration for the `AGENT_STORE` binding, then redeploy
(`npm run deploy:vinext`). KV keys: `sweep-recovery:<settlementRef>`
(pending sweep records, no TTL while pending; see "Sweep recovery" above)
plus, on the KV fallback path only, `replay:<proofId>` and
`spend:<yyyy-mm-dd>`.

Cutover note: the DO starts empty. Replay claims/spend recorded in KV
before the first DO deploy are not migrated — deploy in a quiet window;
the exposure is bounded by the 120s payment validity window (replay)
and one day's cap accounting (spend). Verify after deploy: parallel
same-proof payments return one `200` and the rest `409 replay_rejected`,
and parallel payments cannot exceed `AGENT_MAX_DAILY_USD`.
