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

## 5. Agent payments: replay & daily-spend races

Guardrails (testnet-only enforcement, per-call/daily caps, allowlists,
human-confirmation threshold, MCP bearer auth failing closed, rate
limits) are invariants — see `docs/x402-mcp.md`. Replay/spend state lives
in `src/lib/agent-store.ts` over the `AGENT_STORE` Cloudflare KV binding
(warned in-process fallback for local dev only; per-isolate and
restart-volatile).

### What the reservation pattern does

- **Reserve-then-confirm with unique ids + TTLs** for both proofs and
  spend: `reserveProof`/`confirmProof`/`releaseProof`,
  `reserveSpend(amount, cap)`/`confirmSpend`/`releaseSpend`.
  `claimProof` (reserve + confirm) and `recordSpendUsd` keep the original
  API for existing handlers.
- Replay: a reservation key is written first; the earliest visible
  reservation wins (a later-visible earlier hold makes the loser withdraw);
  confirming writes the final claim key.
- Spend: confirmed spend is an append-only set of unique entry keys — no
  read-modify-write, so concurrent records cannot lose updates.
  Reservations hold cap headroom and expire (default 600s), so an
  abandoned settlement frees the cap; confirming is idempotent (entry key
  = reservation id) and can never double-count. Legacy
  `spend:<yyyy-mm-dd>` aggregates are read as a base amount and never
  double-counted; bindings without KV `list` degrade to the legacy
  aggregate path.
- Offline tests: `npm run test:store` (fake KV, expiry, cap holds,
  idempotent confirm, legacy compatibility, memory store).

### The race that remains — stated plainly

KV is **eventually consistent**: writes can take up to ~60s to propagate
across regions and reads can return cached pre-write values. Therefore
two simultaneous requests in different regions can both observe
"unclaimed proof" / "cap headroom available", both reserve invisibly to
each other, and both proceed. Reservations, earliest-wins, and read-back
shrink the window; **they do not close it**. `scripts/test-agent-store.ts`
pins this with a stale-read simulation so the limitation is executable,
not just prose.

Why not a Durable Object now: strict atomicity needs a DO class export +
migration wired through the vinext/Cloudflare config
(`cloudflare.config.ts` currently declares only assets + KV). Adding that
unverified risks breaking the deploy; the reservation pattern is the
strongest feasible step over KV.

Mitigations today: facilitator settlement is the final arbiter for replay
(a signed proof cannot settle twice on-chain — worst case is a duplicate
resource delivery, not duplicate payment); per-call/daily caps bound
spend-race blast radius to at most a small multiple of the daily cap in
the propagation window; rate limits bound attempt volume.

**Mainnet gate:** move replay/spend arbitration to a Durable Object (or
equivalent strongly-consistent store) before real value; until then the
daily cap is a soft cap under adversarial concurrency.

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
- Settlement currently lands on the router contract with link attribution
  metadata; executed on-chain split via `deposit_muxed` is the remaining
  gap (see `docs/x402-mcp.md`). Receipts label the split as the link's
  configured allocation until that is true on-chain.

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

## 8. Other trust boundaries

- **MCP HTTP:** bearer-key auth, write tools fail closed when
  `MCP_API_KEY` is unset; public reads are opt-in and never open writes.
  Stdio MCP is local-trust (same machine/user). A leaked MCP key lets an
  attacker call write tools within agent caps — caps and confirm
  thresholds are the blast-radius bound.
- **Oracles:** the dual-oracle FX circuit breaker fails closed on stale
  or divergent feeds (contract-enforced `max_age_secs` /
  `max_deviation_bps`); a compromised single feed can halt routing, not
  silently misprice it beyond the deviation bound.
- **Server-prepared XDR:** `/api/tx` prepares unsigned transactions; a
  compromised server could prepare malicious XDR for a user to sign.
  Mitigation is wallet-side review plus confirmation modals showing
  recipient/amount/fee; mainnet should add client-side XDR sanity checks
  (contract id, method, amount) before prompting signature.
- **Secrets hygiene:** no secret keys, bot tokens, facilitator/MCP/
  settler keys in code, logs, or CI. CI (`.github/workflows/ci.yml`) runs
  with a read-only token and no secrets: typecheck, offline agent/store
  tests, production build, contract tests.

## 9. Mainnet gates checklist

Nothing below is optional for real value; each item names the owner
decision or build that closes it.

- [ ] Durable Object (or equivalent) strict atomicity for replay/spend;
      daily cap becomes a hard cap under concurrency.
- [ ] Bot value movement on user-held keys (Mini App signing); bot demo
      signer retired or quarantined to Testnet; dedicated wallet master
      secret separate from bot token until then.
- [ ] Demo wallet removed/disabled in mainnet builds (already refused in
      code); extension/hardware signing only.
- [ ] PQ guardian backup/rotation/revocation UX; no bind-without-backup.
- [ ] Executed on-chain split for facilitator settlement
      (`deposit_muxed` path) or settler sweep with contract-constrained
      authorization, idempotency, alarms, and public reconciliation.
- [ ] Facilitator mainnet registration/keys, asset choice, and
      settlement-failure reconciliation runbook.
- [ ] Client-side XDR verification before signature prompts.
- [ ] Cap/confirm-threshold defaults re-set for real money; allowlists on
      by default for agent payments.
- [ ] Legal entity, licensing wording, support contact, official bot
      handle, custom domain, and fee schedule decided and published.
- [ ] Independent contract + custody review; incident runbook (key
      compromise, facilitator outage, oracle halt, sweep stall).
- [ ] Monitoring/alerting on: settler sweeps, cap approaches, replay
      rejections, MCP auth failures, oracle breaker trips.

Until every box is checked, the honest label stays: **live on Stellar
Testnet — no real funds move.**
