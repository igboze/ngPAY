# ngPAY Orbit — Threat Model & Custody Model

> **Status, honestly:** live on **Stellar Testnet**; mainnet anchors, CCTP
> execution, and NEAR swaps are **adapter-stage**. No real funds move today.
> This document states who can sign what, what each trusted party could do
> if compromised, which races remain open, and the gates that must close
> before mainnet value. Web App and Telegram (Bot + Mini App) have full
> parity — custody differs by signer, not by surface.
>
> ngPAY Orbit — money that routes itself. One link. Every destination.

## 1. Custody model at a glance

| Signer | Who holds the secret | Scope | Mainnet-safe? |
| --- | --- | --- | --- |
| User's Stellar wallet (Freighter/LOBSTR/xBull/Albedo/…) | The user, in their wallet | Web/Mini App contract calls; server prepares unsigned XDR, user signs | Yes — this is the mainnet path |
| Browser demo wallet (`WalletProvider`) | The browser tab, `sessionStorage` only | Stellar Testnet demo; generated in-browser, secret never sent to the server | No — disabled/refused on mainnet |
| Telegram bot demo signer (`telegram-wallet.ts`) | **The ngPAY server** (derived from a Worker secret + Telegram user id) | Bot payments/link/budget creation on Testnet | No — refuses mainnet config |
| Ephemeral demo signers (guided walkthroughs, demo lifecycle) | The server, for throwaway accounts it creates | Testnet demos with Friendbot funds | No |
| PQ guardian (ML-DSA-65) | The user's browser (page memory) | Emergency freeze of a policy-vault allowance | Only with backed-up/hardware key custody (see §4) |
| Settler / sweep signer (router settlement sweep) | The operator, as a server secret | Sweeping settled router funds into link split execution | Only as a constrained, monitored hot signer (see §7) |
| Admin API key (`NGPAY_ADMIN_API_KEY`) | The operator, as a server secret | Triggering sweep-recovery retries via `/api/admin/sweep-recovery` (cannot sign; execution still needs the settler secret) | Only with fail-closed auth, rate limits, and monitoring (see §7) |
| x402 facilitator | Third party (Built on Stellar facilitator) | Verify + settle agent payments; sponsored fees | Trusted for settlement liveness/correctness (see §6) |

Rule of thumb: **anything server-held is Testnet-demo or operator-hot-key
custody and is labelled as such in code and in user-facing copy.** User
funds on mainnet must only ever move under user-held keys.

## 2. Browser demo wallet

- Generated **in the browser** (`Keypair.random()`); the server is only
  asked to Friendbot-fund the public key. The secret never transits the
  network.
- Stored in **`sessionStorage` only** — cleared when the tab/browser
  session ends. Public key, wallet name, and mode (non-secret) may persist
  in `localStorage`.
- Legacy builds persisted the demo secret in `localStorage`; on load the
  current build migrates it into `sessionStorage` and deletes the durable
  copy. If the session secret is gone, the demo identity is cleared with
  an explanatory message rather than resurrecting a sign-less account or
  silently falling through to an extension wallet.
- Signing refuses mainnet configuration / public-network passphrase, and
  the UI labels it "Testnet Demo Wallet (session only)".
- Residual risk: any XSS on the origin can read `sessionStorage` and sign
  as the demo wallet for that session. Acceptable for Friendbot testnet
  funds; another reason demo wallets must never hold real value. Mainnet
  UX must be extension/hardware signing only.

## 3. Telegram bot demo signer (custodial demo)

- Each Telegram user's Testnet keypair is derived server-side:
  `HMAC-SHA256(master_secret, domain ‖ user_id)`. The server can therefore
  sign for **every** bot wallet. This is custodial, and bot copy says so
  ("server-held Testnet demo signer — custodial demo only — never send
  mainnet money here") on the start/wallet/payment/receipt surfaces.
- Gates in code (`src/lib/telegram-wallet.ts`):
  - Derivation **refuses non-Testnet configuration**.
  - Derivation **fails closed without a real master secret**
    (`TELEGRAM_WALLET_MASTER_SECRET`, falling back to webhook secret / bot
    token) outside local development — a public fallback seed would let
    anyone derive every bot wallet.
- Threats: compromise of the master secret (or bot token, while it is a
  fallback) compromises all derived bot wallets, past and future, and
  rotation changes every user's address. Telegram account compromise lets
  an attacker spend that user's demo balance through the bot.
- Mainnet gate: bot-initiated value movement must move to user-held keys
  (Mini App wallet signing / SEP-10-style auth + user-signed XDR), a
  dedicated master secret separate from the bot token, and per-user spend
  limits + confirmation (already present) enforced server-side.

## 4. PQ guardian (ML-DSA-65 emergency freeze)

- Keygen and freeze signing happen **client-side only**
  (`src/app/vault/page.tsx` dynamically imports `src/lib/pq.ts` in the
  browser). Only the 1,952-byte public key (bound on-chain via
  `vault_set_pq_guardian`) and freeze message/signature pairs leave the
  browser. `/api/vault` exposes **no** keygen/sign action and its strict
  schema rejects secret-bearing payloads.
- The contract verifies the FIPS 204 ML-DSA-65 signature natively
  (`env.crypto().ml_dsa_65_verify`, context `ngPAY-PQ-FREEZE-v1`), so a
  compromised server cannot forge a freeze without the guardian secret —
  and cannot unfreeze with it either; freeze is the only guardian power.
- The one server-side PQ use is the guided Testnet walkthrough, which
  generates its **own ephemeral demo keys** for throwaway accounts. It
  never touches a user's guardian secret.
- Residual risks: the guardian secret currently lives only in page
  memory — reload loses it (a bound guardian whose secret is lost can
  never freeze; sponsor-authenticated pause remains available). XSS can
  exfiltrate it during the session. Mainnet gate: guardian backup flow
  (encrypted export / hardware-held key), rotation/revocation UX, and a
  clear warning that binding a guardian without backing it up is a
  one-way door for the freeze path.

### Freeze signature binding & replay (v2 message)

A freeze signature is only useful if it cannot be replayed or moved.
The signed message is therefore the canonical bound format

`FREEZE:v2:{contractId}:{sponsor}:{beneficiary}:{nonce}:{expiry}:{reason}`

(`src/lib/pq.ts` `buildPqFreezeMessage`/`parsePqFreezeMessage`; contract
`validate_freeze_message`). The contract id, sponsor and beneficiary in
the signed bytes must equal the deployment and call arguments, the
expiry must be in the future and at most 24h out (clients sign 10
minutes), and the nonce must be strictly greater than the last consumed
nonce stored on-chain per (sponsor, beneficiary) — consumed on success,
never reset by guardian rotation. So one signature freezes exactly one
allowance, once; after an unfreeze it is dead, and a signature captured
from one allowance/vault/deployment cannot freeze another.

**Deployed-contract implication, honestly:** the vault contract
currently live on Testnet (`CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7`)
predates this and does not parse the message at all — against it, any
guardian-signed message freezes any of that sponsor's allowances,
repeatedly. Two layers close this at different times:

1. **Ships now, no redeploy:** clients already sign the bound v2
   message (the old contract accepts it, since it ignores message
   content) and `/api/tx` refuses to prepare a freeze whose message is
   unbound, expired or far-future. This bounds replay through the app
   to the 10-minute expiry, but a direct contract call bypasses the
   API, so it is mitigation, not enforcement.
2. **Needs redeploy/migration:** on-chain binding + nonce consumption,
   `create_allowance` refusing to overwrite an existing policy (with
   `update_allowance` preserving spent/frozen/balance), the true
   rolling-window spend log, and TTL extension on every write all live
   in the updated contract source. They take effect only when that
   contract is deployed and `NEXT_PUBLIC_NGPAY_POLICY_VAULT_CONTRACT_ID`
   points at it. Existing allowances do not move by themselves: funds
   sit in the old contract, so migration means sponsor withdraws
   unspent balance from the old vault and re-creates the allowance (and
   re-binds the guardian) on the new one — acceptable on Testnet with
   practice money, and a hard mainnet gate to do before real funds.
   The `vault_update_allowance` API operation likewise only works
   against the redeployed contract; before that its prepare simulation
   fails and no transaction is produced.

### Allowance overwrite & rolling window

`create_allowance` for an existing (sponsor, beneficiary) pair now
refuses (`AllowanceAlreadyExists`) instead of silently resetting spent
amounts, the frozen flag and the balance; terms change via
`update_allowance`, which preserves all three. The spending cap is a
true rolling window — each spend stops counting exactly one period
after it happened (per-spend log, compacted conservatively) — not a
fixed window that resets in full. Both are contract-side and subject
to the same redeploy note above; until then the deployed contract
still overwrites and still uses a fixed window, and UI copy describes
the rolling behaviour the updated contract enforces.

## 5. Agent payments: replay & daily-spend races

Guardrails (testnet-only enforcement, per-call/daily caps, allowlists,
human-confirmation threshold, MCP bearer auth failing closed, rate
limits) are invariants — see `docs/x402-mcp.md`. Replay/spend state
lives in `src/lib/agent-store.ts`, backend preference:
**`AgentStoreDO` Durable Object > `AGENT_STORE` KV > in-process memory**
(warned, local-dev only).

### Strict atomicity via Durable Object

One global DO instance (`worker/agent-store-do.ts`, exported from the
custom Worker entry `worker/index.ts`, declared in
`cloudflare.config.ts` `exports`) serializes every reserve/confirm/
release across all isolates and regions. The state machine
(`src/lib/agent-store-core.ts`) is synchronous check-and-mutate; the DO
persists each mutation to its storage before replying, and the only
awaits are storage operations (input gates hold other events). Result:
parallel same-proof payments produce exactly one delivery
(`409 replay_rejected` for the rest), and parallel spend reservations
can never exceed the daily cap — the cap check *is* the reservation,
there is no check-then-record window.

Handlers wire reserve → settle → confirm/release
(`reserveAgentPayment`): x402 holds cap headroom + proof, MCP
`pay_link`/`create_payment_link` hold cap headroom. Settlement failure
releases both (proof not burned, headroom restored); unconfirmed holds
expire after 10 minutes. Confirm-after-settlement is best-effort with
loud logging — funds already moved, so delivery must not fail; hold
expiry plus facilitator arbitration bound that residual risk.

Verified locally in workerd (Miniflare) against the built bundle: DO
export present in the bundle + worker config, `/api/health` 200,
parallel claims/reservations arbitrated exactly, and handlers reaching
the namespace via `ctx.exports.AgentStoreDO` (stashed by the entry;
stubs are re-acquired per operation because Workers I/O objects cannot
cross requests). **Live only after the first deploy carrying the DO
export** creates the namespace and the parallel-payment check in
`docs/x402-mcp.md` passes against the deployed Worker. The DO starts
empty at cutover: KV-era claims/spend are not migrated (bounded by the
120s payment validity window and one day's cap accounting).

### Fallback race that remains — stated plainly

If the DO namespace is unavailable, the KV fallback keeps
reserve-then-confirm with unique ids, earliest-visible-wins,
append-only spend entries, and an in-isolate mutex. KV is **eventually
consistent** (writes can take ~60s to propagate), so two simultaneous
requests in different regions can both observe "unclaimed" / "headroom
available" and both proceed; `scripts/test-agent-store.ts` pins this
with a stale-read simulation. The memory fallback is weaker still
(single isolate, restart-volatile) and warns loudly. Mitigations in
fallback mode: facilitator settlement is the final replay arbiter (a
signed proof cannot settle twice on-chain — worst case duplicate
delivery, not duplicate payment); caps bound spend-race blast radius;
rate limits bound attempt volume.

**Mainnet gate:** DO strict atomicity implemented in code; remaining
is operational — deploy, verify parallel arbitration live, and alarm
if the store ever falls back to KV/memory in production (the fallback
warning log is the signal today).

## 6. Facilitator trust (x402)

- In facilitator mode the Built on Stellar facilitator verifies the
  agent's signed authorization and settles it (fees sponsored). ngPAY
  trusts it for: correct verification (amount/asset/payTo match the
  challenge), settlement actually landing, and honest success/failure
  reporting. A lying or compromised facilitator could claim settlement
  that never landed (resource delivered unpaid) or censor/delay
  settlement; it cannot redirect funds beyond the signed authorization
  or exceed the signed amount.
- Mock mode (no facilitator key) is simulated, labelled mock in every
  receipt, and never fabricates a transaction hash.
- The facilitator API key is a server-only secret; compromise lets an
  attacker settle payments as ngPAY's resource server (bounded by agent
  caps and payer signatures) — rotate on suspicion, never log it.
- Settlement lands on the router contract with link attribution metadata;
  the executed split is the settler-signed `sweep_settlement` that follows
  (proven on Testnet; live in the deployed app only once
  `NGPAY_SETTLER_SECRET` is set and deployed). Receipts claim
  `executed_split` only on a confirmed sweep tx and otherwise label the
  split as the link's configured allocation. A failed/unconfigured sweep
  persists a pending sweep-recovery record so the stranded amount is
  retryable with the same idempotent `settlementRef` (see §7 and
  `docs/x402-mcp.md` "Sweep recovery").

## 7. Settler / sweep trust

Where a settler sweep moves funds that settled to the router into
executed link splits (a `sweep_settlement`-style operation authorized by
an operator-held settler secret, e.g. `NGPAY_SETTLER_SECRET`), that
signer is a **hot operator key** and must be treated as such:

- Whoever holds the settler secret can trigger sweeps. The contract must
  constrain what a sweep can do — ideally: only sweep amounts actually
  settled/attributed to a link, only into that link's configured split
  destinations, no arbitrary recipient, no amount inflation — so a
  compromised settler can at most accelerate or grief legitimate sweeps,
  not steal. If the contract cannot enforce that, the settler is fully
  custodial over unsettled router funds and must be documented and
  monitored as such.
- Operational requirements before mainnet: dedicated secret (never shared
  with bot/facilitator/MCP keys), least-privilege contract authorization,
  sweep amount/rate alarms, idempotent sweep ids (replay-safe), public
  reconciliation (settled vs swept vs split, checkable on the ledger),
  and a rotation/revocation path that does not strand funds.
- Users must be told, in copy, that between settlement and sweep their
  payment sits in the router under operator-triggered execution — the
  receipt already distinguishes settled vs split-executed states.

### Sweep recovery records and the admin endpoint

Stranded settlements (settled to the router, sweep not yet executed) are
persisted as recovery records in the `AGENT_STORE` KV binding
(`sweep-recovery:<settlementRef>`, `src/lib/sweep-recovery.ts`), with a
labelled in-process memory fallback when KV is unbound — memory records
reset on restart and must never be treated as durable. Pending records
have no TTL; terminal (`recovered` / `already_swept`) records expire
after 90 days. KV's eventual consistency applies here too: a stale read
can miss a record or a status update across regions, but it cannot cause
a double-pay — every retry reuses the same `settlementRef` and the
contract's idempotency record rejects the second sweep
(`already_swept`, treated as terminal success). Terminal status is
monotonic in the store, and a ref's link/asset/amount binding is
immutable (conflicts refused), so a corrupted or replayed write cannot
rebind a settlement to a different link or amount.

Mismatched-asset rescue: settlements attributed to a link whose asset
differs from the settled asset are rescued by sweeping to a registered
destination link whose asset matches, under the settlementRef derived
from the original binding. This does not widen the drain surface:
dual authorization (admin key + settler), on-chain mismatch/match
verification, destinations restricted to the destination link's split
configuration, amount capped by router balance, idempotent ref.
Refund-to-payer was rejected (payer not reliably attributable;
arbitrary-address payout widens blast radius). Residual trust is the
same as sweep: operator/settler trusted that the settlement landed,
with the persisted record + settlement tx as audit trail. Prevention
is at the x402 handler: `422 link_asset_mismatch` before settlement.

Retry paths, in order of operator control:

- **Admin endpoint** `POST/GET /api/admin/sweep-recovery`: Bearer
  `NGPAY_ADMIN_API_KEY`, **fail-closed** (unset → 503 for every request,
  wrong → 401, no public-reads opt-in), rate limited per IP/key. It can
  list records, retry one/all (bounded), record a pending settlement,
  and recover with explicit parameters — the path for settlements that
  predate record persistence. A leaked admin key lets an attacker
  *trigger* sweeps, but execution still requires the settler secret
  server-side and swept funds can only go to the named link's configured
  destinations, never to the caller; the residual risk is griefing
  (sweeping router balance into a chosen link's split, fee burn on
  repeated failing retries) bounded by the router balance, rate limits,
  and the immutable-binding rule. Keep the admin key distinct from
  `MCP_API_KEY` and the settler secret; rotate on suspicion.
- **Bounded auto-retry:** after a paid x402 request, at most one older
  pending record is retried opportunistically (60s cooldown, 10-attempt
  cap, settler-configured only, failure never affects the current
  request; `SWEEP_RECOVERY_AUTO_RETRY=false` disables). This bounds
  fee-griefing from a permanently failing record while healing transient
  failures without operator action.
- **Explicit parameters are trusted operator input.** The contract
  cannot verify that a named settlement really landed; the admin
  recover path inherits the settler trust above. Verify the settlement
  tx on the ledger before recovering an explicit case, and reconcile the
  router balance — it may hold more than the one known stranded amount.

## 8. Other trust boundaries

- **MCP HTTP:** bearer-key auth, write tools fail closed when
  `MCP_API_KEY` is unset; public reads are opt-in and never open writes.
  Stdio MCP is local-trust (same machine/user). A leaked MCP key lets an
  attacker call write tools within agent caps — caps and confirm
  thresholds are the blast-radius bound. The **admin sweep-recovery
  endpoint** is stricter: dedicated `NGPAY_ADMIN_API_KEY`, fail-closed
  when unset, no public reads ever (see §7).
- **Oracles:** the dual-oracle FX circuit breaker fails closed on stale
  or divergent feeds (contract-enforced `max_age_secs` /
  `max_deviation_bps`); a compromised single feed can halt routing, not
  silently misprice it beyond the deviation bound.
- **Server-prepared XDR:** `/api/tx` prepares unsigned transactions; a
  compromised server could prepare malicious XDR for a user to sign.
  Mitigation is wallet-side review plus confirmation modals showing
  recipient/amount/fee; mainnet should add client-side XDR sanity checks
  (contract id, method, amount) before prompting signature.
- **Telegram identity (fixed 2026-12-31 test pass):** the web bot
  simulator no longer accepts a client-chosen session id as identity.
  Sessions are server-issued, HMAC-signed, expiring tokens bound to an
  unguessable `sim:` identity whose demo wallet derives under a
  separate domain from real Telegram users; a forged/missing token
  starts a fresh practice session, never the requested user. The real
  webhook fails closed in production when `TELEGRAM_WEBHOOK_SECRET`
  is unset. Confirm-before-pay callbacks require a server-side pending
  record bound to user, action and exact parameters, single-use and
  expiring — a bare `confirm_*` executes nothing. Bot/MCP payments
  branch on the link's registered asset: confirmations state the asset
  that will actually move, and unsupported asset paths are refused
  before confirmation rather than reverting after it.
- **Rate limiting (fixed 2026-12-31):** limits are global, enforced
  atomically in the AgentStore Durable Object (KV/memory fallbacks are
  labelled degraded), not per-isolate. Money/demo/admin endpoints fail
  closed (503) when no durable limiter is available in production;
  public reads degrade open. Unauthenticated demo server-payer
  endpoints are capped at practice-sized amounts, testnet-only,
  cross-site-refused and globally limited. Security headers
  (CSP/HSTS/XFO/XCTO/Referrer/Permissions) ship on every response;
  CSP still allows `unsafe-inline` scripts until a nonce pipeline
  exists.
- **Oracle freshness (fixed 2026-12-31):** `/api/oracles` exposes
  per-feed age, fallback status and a fresh/degraded/stale verdict;
  stale quotes are refused or blanked in consumers instead of being
  presented as live. The on-chain guard attestation can still be old
  on Testnet — that now degrades the verdict visibly rather than
  hiding.
- **Secrets hygiene:** no secret keys, bot tokens, facilitator/MCP/
  settler keys in code, logs, or CI. CI (`.github/workflows/ci.yml`) runs
  with a read-only token and no secrets: typecheck, offline agent/store
  tests, production build, contract tests.

## 9. Mainnet gates checklist

Nothing below is optional for real value; each item names the owner
decision or build that closes it.

- [ ] Durable Object strict atomicity deployed + verified live
      (implemented in code: `AgentStoreDO`; first deploy creates the
      namespace — then parallel-payment check + fallback alarm).
- [ ] Bot value movement on user-held keys (Mini App signing); bot demo
      signer retired or quarantined to Testnet; dedicated wallet master
      secret separate from bot token until then.
- [ ] Demo wallet removed/disabled in mainnet builds (already refused in
      code); extension/hardware signing only.
- [ ] PQ guardian backup/rotation/revocation UX; no bind-without-backup.
- [ ] Vault contract redeployed with bound single-use freeze messages,
      no-overwrite allowances and the rolling-window log; allowances and
      guardians migrated off the current Testnet deployment (see §4).
- [ ] Executed on-chain split for facilitator settlement: settler sweep
      with contract-constrained authorization and idempotency is built
      and Testnet-proven, and stranded settlements now persist as
      recovery records with an authenticated admin retry endpoint;
      remaining before mainnet: deploy with settler + admin secrets set,
      sweep alarms, and public settled-vs-swept reconciliation.
- [ ] Facilitator mainnet registration/keys, asset choice, and
      settlement-failure reconciliation runbook.
- [ ] Client-side XDR verification before signature prompts.
- [ ] Cap/confirm-threshold defaults re-set for real money; allowlists on
      by default for agent payments.
- [ ] Legal entity, licensing wording, support contact, official bot
      handle, custom domain, and fee schedule decided and published.
- [ ] `TELEGRAM_WEBHOOK_SECRET` set in production (webhook now 503s
      without it) and DO/KV bindings verified (money/demo/admin
      endpoints 503 without a durable rate limiter, by design).
- [ ] Independent contract + custody review; incident runbook (key
      compromise, facilitator outage, oracle halt, sweep stall).
- [ ] Monitoring/alerting on: settler sweeps, pending sweep-recovery
      records (age/attempts), cap approaches, replay rejections, MCP and
      admin auth failures, oracle breaker trips.

Until every box is checked, the honest label stays: **live on Stellar
Testnet — no real funds move.**
