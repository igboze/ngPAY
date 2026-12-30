<p align="center"><img src="public/brand/logo-on-black.svg" alt="ngPAY Orbit" width="420" /></p>

# ngPAY Orbit — Africa-to-Global Programmable Money OS on Stellar (Protocol 30 "Bell")

[![CI](https://github.com/igboze/ngPAY/actions/workflows/ci.yml/badge.svg)](https://github.com/igboze/ngPAY/actions/workflows/ci.yml)

> **Money that routes itself. One link. Every destination.**
> Brand identity, logo files, tokens, and claim rules: [`BRAND.md`](./BRAND.md) (mandatory for contributors and AI agents).

**100% Native Stellar Protocol 30 ("Bell") · Full Web App + Telegram Bot & Mini App Parity · Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).**

- **Live Production App (Cloudflare Workers):** https://ngpay-orbit.igbozeigboze.workers.dev
- **Shareable CAP-84 `W...` Live Checkout:** https://ngpay-orbit.igbozeigboze.workers.dev/pay/1001
- **Interactive Telegram Bot Simulator & Webhook:** https://ngpay-orbit.igbozeigboze.workers.dev/telegram

**Hero flow: African freelancer income, split at receipt.** A client abroad pays one Orbit Link, and the money arrives already divided across the freelancer's **wallet / savings / spend** pockets in a single Stellar transaction — no manual sorting after payday. (The savings pocket routes to the freelancer's chosen savings wallet and **earns no yield today**; no rate is quoted until a real, disclosed source is live — see [`docs/savings-yield.md`](./docs/savings-yield.md).)

Everything else is supporting proof around that flow: a dual-oracle FX circuit breaker for Naira rates, a delegated policy vault with a post-quantum guardian for family/team/agent budgets, and x402 + MCP agent payments with hard caps. It is accessible identically from the **Web App** and **Telegram (Bot + Mini App)** — same `orbit-service` engine, no feature drift.

> **Environment, honestly:** the contracts and flows below are **live on Stellar Testnet**; no real funds move today. Mainnet fiat anchors, CCTP mainnet execution, and NEAR Intents mainnet swaps are **adapter-stage**. See [Honest limitations](#honest-limitations).

---

## Judge Quickstart (under 3 minutes, no wallet, no keys)

1. **One-click real split — `/judge`:** open the judge demo on the live app (once this branch is deployed) or locally after `npm run dev` at **http://localhost:3000/judge**, then press **"Run the split"**. The server reads the seeded link's rule on-chain, pays it **10 test XLM** from a fresh Friendbot-funded ephemeral Testnet account via `deposit_muxed`, and only claims "executed" after the RPC confirms the transaction `SUCCESS` — you get the split breakdown, before/after destination balances, and the explorer link. Rate-limited, amount-capped (hard cap 25 test XLM), Testnet-only (mainnet config is refused). Env: `JUDGE_DEMO_LINK_ID` (default `1001` — verified on-chain 2026-12-30: active, asset = native XLM SAC, split 60/25/15; a link registered with any other asset is refused with a clear error), `JUDGE_DEMO_AMOUNT_XLM`, `JUDGE_DEMO_RATE_LIMIT_PER_MINUTE`. A verified run of exactly this flow (10 test XLM → 6 / 2.5 / 1.5, ledger 6519962): [`da61abc4...762e8`](https://stellar.expert/explorer/testnet/tx/da61abc4761559d04068a081a223f028ab316d4bdd6897b768f2a1ee9db762e8).
2. **Sample checkout — `/pay/1001`:** the seeded link's public checkout (CAP-84 `W...` muxed address + QR), payable with a connected wallet or the Testnet demo signer: https://ngpay-orbit.igbozeigboze.workers.dev/pay/1001
3. **Proof transactions:** deployed contracts and verifiable Testnet txs (register + atomic split, dual-oracle guard, allowance + ML-DSA-65 freeze) are tabulated under [Live Stellar Testnet Deployments](#live-stellar-testnet-deployments--verifiable-on-chain-proofs) below — every hash links to Stellar Expert.
4. **Supporting surfaces:** `/rails` (FX guard + cash-out adapters), `/vault` (budgets + guardian), `/telegram` (Bot + Mini App parity simulator), and agent payments in [`docs/x402-mcp.md`](./docs/x402-mcp.md).
5. **Freelancer pilot — `/pilot`:** signup for pilot cohorts (starts on Testnet). Signups store in the `AGENT_STORE` Cloudflare KV binding; on a deployment without that binding the page and API say so plainly and refuse rather than losing signups.

---

## Why Stellar Protocol 30 ("Bell")?

| Capability | Protocol Feature Used | On-Chain Contract |
| --- | --- | --- |
| **Deterministic Shareable Payment Links** | **CAP-84 `W...` Muxed Contract Addresses** (`MuxedAddress` + native `StrKey.encodeMuxedContract`) + `/pay/[id]` checkouts | `ngpay_router` |
| **Atomic 3-Way Auto-Split Settlement (hero flow)** | 10,000-BPS exact fund conservation across Owner Wallet, Savings Wallet, and Spend Sink in 1 Soroban tx — freelancer income split at receipt | `ngpay_router` |
| **Manipulation-Resistant Dual-Oracle FX Guard** | **SEP-40 Cross-Contract Reflector Oracle** reads + live secondary attestations + staleness & max-deviation circuit breaker | `ngpay_oracle_guard` |
| **Family / Team / AI-Agent Spend Caps** | **Protocol 27 Delegated Rolling-Window Allowance** with merchant allowlists, top-ups, withdrawals & 1-tap freeze | `ngpay_policy_vault` |
| **Genuine Quantum-Safe Emergency Lock** | **CAP-87 Native Post-Quantum `env.crypto().ml_dsa_65_verify`** verified live on Testnet with real NIST FIPS 204 **ML-DSA-65** (`@noble/post-quantum`, 1,952B pubkey / 3,309B sig) | `ngpay_policy_vault` |
| **Live SEP-10 / SEP-24 Cash Rails & Bridges** | Real **SEP-10 auth -> SEP-24 interactive ramp** (`testanchor.stellar.org`), **Circle CCTP v2 (Domain 27)** + Iris Sandbox lookup, and **NEAR Intents 1Click -> Stellar** | Web (`/rails`) + Bot (`/sep24`, `/bridge`) |
| **100% Web ↔ Telegram Parity** | Shared `src/lib/orbit-service.ts` core powers BOTH the Next.js Web/Mini App UI (`Telegram.WebApp` SDK) AND `/api/telegram/webhook` (12 slash commands + inline keyboards) | `/telegram` + `/api/telegram/*` |

---

## Quick Start (1-Command Local Setup — Zero Database Required)

All financial state lives directly on Stellar Soroban Testnet, so judges and contributors can run Web + Telegram Bot simulation locally with **no Postgres setup and no secrets**:

```bash
git clone https://github.com/igboze/ngPAY.git
cd ngPAY
npm install
npm run dev
```

Open **http://localhost:3000** in your browser:
- Click **"1-Click Signer"** (Testnet-only Friendbot-funded keypair that signs real Soroban transactions & SEP-10 challenges on Desktop Web, Mobile, and inside Telegram Mini App) OR **"Connect Wallet"** (Freighter, xBull, Albedo, Lobstr via `@creit.tech/stellar-wallets-kit` v2.8).
- Visit **`/telegram`** to test the live Telegram Bot webhook engine directly in a split-view chat simulator or connect your `@BotFather` token in 1 click.

### Run Automated Verification Suites

```bash
# 1. Soroban Rust unit tests (all 3 contracts)
cargo test

# 2. TypeScript strict typecheck + 7-part live Stellar Testnet + ML-DSA-65 + SEP-24 + Telegram smoke suite
npx tsc --noEmit && npm run test:smoke

# 3. Build optimized Protocol 30 WASM binaries (requires wasm32v1-none target & stellar-cli >= 30.1.0)
stellar contract build

# 4. Production Next.js build
npm run build
```

---

## Live Stellar Testnet Deployments & Verifiable On-Chain Proofs

All 3 Soroban v30 contracts are deployed and verified on **Stellar Testnet (Protocol 30)**:

### Deployed Smart Contracts

| Contract | Stellar Testnet Contract ID | Explorer | Optimized WASM |
| --- | --- | --- | --- |
| **`ngpay_router`** | `CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP) · [Stellar Lab](https://lab.stellar.org/r/testnet/contract/CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP) | 12,040 bytes |
| **`ngpay_oracle_guard`** | `CDH2IWVLON6OZAW65LNVR7LJDHBDAJMNUIJU6WATPAFDTCOPGZDAX5LS` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CDH2IWVLON6OZAW65LNVR7LJDHBDAJMNUIJU6WATPAFDTCOPGZDAX5LS) · [Stellar Lab](https://lab.stellar.org/r/testnet/contract/CDH2IWVLON6OZAW65LNVR7LJDHBDAJMNUIJU6WATPAFDTCOPGZDAX5LS) | 11,282 bytes |
| **`ngpay_policy_vault`** | `CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7) · [Stellar Lab](https://lab.stellar.org/r/testnet/contract/CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7) | 10,817 bytes |

### Verifiable Testnet Proof Transactions

| Proof Action | Details | Stellar Testnet Transaction |
| --- | --- | --- |
| **Deploy Contracts (3)** | `ngpay_router`, `ngpay_oracle_guard`, `ngpay_policy_vault` | [`d1d3da50...7c591`](https://stellar.expert/explorer/testnet/tx/d1d3da5030240a8552ac6e72d2f286dedf787f24d51604d2171665b73d47c591) · [`6c8b485e...8fb69`](https://stellar.expert/explorer/testnet/tx/6c8b485e80ee1294cf77a4368a3700a2b0c62bdafcbb41f72da6808d5338fb69) · [`f67f098d...924bb`](https://stellar.expert/explorer/testnet/tx/f67f098d535aa31ff757b7f8fc6f819912dd5bbb22c4a2b8960207077cf924bb) |
| **Dual-Oracle Reflector + Secondary Attestations** | Configured live Reflector `XLM` & `EUR` + secondary attestations -> active dual-source median & non-zero `spread_bps` | [`40bdd003...31a3d`](https://stellar.expert/explorer/testnet/tx/40bdd003bba97490778a3a92162dae1e0088ab91c8155d8cf0227e9cac531a3d) · [`9a82c267...ceb85`](https://stellar.expert/explorer/testnet/tx/9a82c267c38a3cfacceeee6bb0000e072c31d05a387db7a03e14bb6fb9eceb85) · [`e6f0787b...cece8`](https://stellar.expert/explorer/testnet/tx/e6f0787b2625d7b4324e9d2e1c9cfb5e8dd318ad7ac9621c7c4efc90be9cece8) |
| **Register Link `#1001` + CAP-84 `W...` Atomic Split** | Paid **100 XLM** to **`WBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5UAAAAAAAAAAD5FGYI`** -> atomically split 60 / 25 / 15 XLM | [`65339e5d...4ff3d`](https://stellar.expert/explorer/testnet/tx/65339e5db89bddfd41e770198ba7f705eb1cfa4cc31c419b8b7e4e50cad4ff3d) · [`3ad6a5f0...36229`](https://stellar.expert/explorer/testnet/tx/3ad6a5f000ca631dff15c7c1d211b2b7581f9f99e83f98d19a3298c1b9d36229) |
| **Delegated Allowance + Direct Spend** | Funded 250 XLM (100 XLM/24h cap) + beneficiary spent 40 XLM to allowlisted merchant | [`cca518c6...5d48b2`](https://stellar.expert/explorer/testnet/tx/cca518c614c01291332d9f80f343e441c0cacab55115456681f86c8fa55d48b2) · [`72d6dccc...5182a`](https://stellar.expert/explorer/testnet/tx/72d6dcccb191840078af6ca874d1954f2b04a3fff735cf32cbe05702c765182a) |
| **REAL FIPS 204 CAP-87 ML-DSA-65 Emergency Freeze** | Bound real 1,952B FIPS 204 ML-DSA-65 pubkey & executed **real 3,309B `pq_emergency_freeze`** verified by native `ml_dsa_65_verify` (emitted `PqEmergencyLocked` without sponsor Ed25519 sig!) | [`9b672cd8...065f2`](https://stellar.expert/explorer/testnet/tx/9b672cd82bce1ed19c0c6c236e3e1834797a1f8b662dd5121a81324aed1065f2) · **[`acb04f21...1af4`](https://stellar.expert/explorer/testnet/tx/acb04f21644196fdc29ec4d7c1feb2f4d3a0672ddf5ec8b2524a07af1cea1af4)** |

---

## 100% Web App ↔ Telegram Parity Architecture

Both surfaces call the **exact same `src/lib/orbit-service.ts` core** — zero duplicated logic and zero feature drift:

```mermaid
flowchart LR
    Web["Web App Browser\n(Freighter / xBull / Albedo / Signer)"]
    TMA["Telegram Mini App\n(Telegram.WebApp + Testnet Signer)"]
    TGBot["Telegram Bot Chat\n(/start, /split, /vault, /pqfreeze, /sep24, /bridge)"]

    Core["Unified Orbit Service\n(src/lib/orbit-service.ts + pq.ts + sep24.ts + muxed.ts)"]

    subgraph Stellar["Stellar Protocol 30 ('Bell') Testnet"]
        Router["ngpay_router\n(CAP-84 W... Auto-Split)"]
        OracleGuard["ngpay_oracle_guard\n(SEP-40 Dual-Oracle)"]
        PolicyVault["ngpay_policy_vault\n(Allowances + CAP-87 ML-DSA-65)"]
    end

    Rails["Live External Rails\n(Reflector · SEP-10/24 · CCTP Iris · NEAR Intents)"]

    Web --> Core
    TMA --> Core
    TGBot --> Core
    Core --> Router
    Core --> OracleGuard
    Core --> PolicyVault
    Core --> Rails
```

### Setting Up Your Live Telegram Bot (`@BotFather`)
1. Create a bot in `@BotFather` and set `TELEGRAM_BOT_TOKEN` + `NEXT_PUBLIC_APP_URL` (your HTTPS URL, e.g. Railway) in environment variables.
2. Open `/telegram` (or `POST /api/telegram/setup`) to automatically register `/api/telegram/webhook`, all 12 slash commands, and the native **"Open ngPAY Orbit"** Mini App button.

---

## Transparency: Live on Stellar Testnet vs. Mainnet Production Adapters

| Feature | Status in This Repo | Technical Details |
| --- | --- | --- |
| **`ngpay_router` CAP-84 `W...` Auto-Split + `/pay/[id]`** | **100% Live on Stellar Testnet** | Supports BOTH connected wallet signing (`StellarWalletsKit` / Testnet Signer via `/api/tx`) and 1-click Friendbot demo |
| **Judge demo `/judge` + pilot `/pilot`** | **In this branch; live after deploy** | `/judge` runs a real capped `deposit_muxed` split per click (ephemeral Friendbot payer, RPC-confirmed before claiming executed); `/pilot` stores signups in `AGENT_STORE` KV and honestly refuses when the binding is absent |
| **x402 executed split (`sweep_settlement`)** | **Proven on Testnet; live in app after deploy + settler secret** | **Proven on Stellar Testnet 2026-12-30:** sweep-capable router `CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP` deployed ([deploy tx](https://stellar.expert/explorer/testnet/tx/4fbbf295dad2830e03e8130ce0db775029cb5fdc4a55721b1e2c24e7ff3b4b9b)), `set_settler` called immediately, seeded link 1001 recreated (60/25/15, XLM SAC). A 10 XLM settlement transfer into the router ([tx](https://stellar.expert/explorer/testnet/tx/8d9e3922251e73948747373c55bdabb7fc50d3f4bdb0e06d0d26cf957b0efecc)) was swept by `sweep_settlement` ([tx](https://stellar.expert/explorer/testnet/tx/d1efb06dbbf1cf95d4660a054ba5832ca19935481fa11b6d5db4550f9d7ecd26)): destination balances moved exactly +6 / +2.5 / +1.5 XLM, router returned to 0, and replaying the same `settlement_ref` was rejected on-chain (contract error #10). What remains for the deployed app: set `NGPAY_SETTLER_SECRET` (settler key) as a Worker secret and deploy this branch; until then the live app still runs the previous build and x402 receipts there stay allocation-only. (see [`docs/x402-mcp.md`](./docs/x402-mcp.md)). Direct `deposit_muxed` payments (checkout, judge demo, MCP `pay_link`) already execute their split in that tx |
| **`ngpay_oracle_guard` Dual-Oracle Circuit Breaker** | **100% Live on Stellar Testnet** | Live Reflector `XLM` & `EUR` cross-contract reads + live secondary attestations (active non-zero `spread_bps`); `USD/NGN` pulls live spot FX since Reflector Testnet FX covers `EUR/GBP/CHF/CAD/MXN/ARS/BRL/THB/XAU` |
| **`ngpay_policy_vault` + CAP-87 ML-DSA-65 Freeze** | **100% Live on Stellar Testnet** | Full policy lookup (`get_policy`), wallet-signed vault management, real `@noble/post-quantum` FIPS 204 ML-DSA-65 keygen/sign, and verified on-chain `pq_emergency_freeze` |
| **SEP-10 + SEP-24 Interactive Ramp** | **100% Live on Stellar Testnet (`testanchor.stellar.org`)** | Live SEP-10 challenge/sign/JWT + real interactive deposit/withdraw URLs; Mainnet African anchors (LinkIO `NGNC`, Yellow Card, MoneyGram) listed as production adapters requiring Mainnet KYB |
| **Circle CCTP v2 (Domain 27) & NEAR Intents 1Click** | **Live Quotes + Live Iris Sandbox Lookup** | Live NEAR Intents `EXACT_OUTPUT` quotes into Stellar `USDC`/`XLM` + live Circle Iris v2 Sandbox attestation checker; live Mainnet deposit execution uses `NEAR_INTENTS_JWT` |
| **Telegram Bot + Mini App** | **100% Live Engine + Webhook Simulator** | Full `/api/telegram/webhook` + `/telegram` interactive simulator + `Telegram.WebApp` SDK integration across all routes |

---

## Honest limitations

- **Testnet only today.** All three contracts and every flow proven here run on Stellar Testnet with free test tokens. No real funds move; mainnet is refused in the agent-payments and judge-demo code paths.
- **Savings earns no yield.** The savings leg routes to a chosen savings wallet. There is no live yield source, no APY, and none is quoted anywhere ([`docs/savings-yield.md`](./docs/savings-yield.md)).
- **Mainnet rails are adapters.** African fiat anchors (Paj Cash, LinkIO, Yellow Card, MoneyGram), CCTP mainnet execution, and NEAR Intents mainnet swaps are adapter-stage pending partners, licensing/KYB, and a first live corridor ([`docs/mainnet-corridor.md`](./docs/mainnet-corridor.md)). USD/NGN display rates combine Reflector Testnet oracles with live spot FX because Reflector's Testnet FX feed does not cover NGN.
- **Executed split for x402 is proven on-chain, app deploy pending.** **Proven on Stellar Testnet 2026-12-30:** sweep-capable router `CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP` deployed ([deploy tx](https://stellar.expert/explorer/testnet/tx/4fbbf295dad2830e03e8130ce0db775029cb5fdc4a55721b1e2c24e7ff3b4b9b)), `set_settler` called immediately, seeded link 1001 recreated (60/25/15, XLM SAC). A 10 XLM settlement transfer into the router ([tx](https://stellar.expert/explorer/testnet/tx/8d9e3922251e73948747373c55bdabb7fc50d3f4bdb0e06d0d26cf957b0efecc)) was swept by `sweep_settlement` ([tx](https://stellar.expert/explorer/testnet/tx/d1efb06dbbf1cf95d4660a054ba5832ca19935481fa11b6d5db4550f9d7ecd26)): destination balances moved exactly +6 / +2.5 / +1.5 XLM, router returned to 0, and replaying the same `settlement_ref` was rejected on-chain (contract error #10). What remains for the deployed app: set `NGPAY_SETTLER_SECRET` (settler key) as a Worker secret and deploy this branch; until then the live app still runs the previous build and x402 receipts there stay allocation-only. The settler is a trusted hot key on Testnet (funds can only go to a link's configured destinations, never to the settler); mainnet needs a custody redesign ([`docs/x402-mcp.md`](./docs/x402-mcp.md), [`docs/threat-model.md`](./docs/threat-model.md)).
- **Demo signers are custodial and Testnet-only.** The browser demo signer and the Telegram bot's server-derived wallets exist so judges/users can sign real Testnet transactions without setup; they must never hold real funds. Mainnet requires user-held keys.
- **Durable state is KV-grade, not strict.** Replay/spend/pilot records use Cloudflare KV (eventually consistent) with reserve-then-confirm layering; strict atomicity needs a Durable Object before mainnet value. Without the `AGENT_STORE` binding, agent replay/spend falls back to a warned in-process store (local dev only) and pilot signup refuses outright.
- **Pre-pilot, pre-revenue.** No traction or revenue numbers are claimed anywhere in this repo; the pilot exists to earn the first real ones ([`docs/traction-kit.md`](./docs/traction-kit.md), [`docs/business-model.md`](./docs/business-model.md)).

---

## License

MIT — Open-source submission for **Stellar Hacks: Full Orbit**.

## Agent Payments: x402 + MCP (Stellar Testnet prototype)

ngPAY Orbit is operable by AI agents, with guardrails. **Testnet prototype — no real funds move; mainnet is refused in code.**

- **x402 paywall:** `GET /api/x402/pay/[linkId]` and `/api/x402/resource` implement the x402 v2 `exact` scheme on `stellar:testnet`. Unpaid requests get HTTP 402 with payment requirements settling to the **router contract** with the Orbit Link's `W...` muxed address carried as attribution metadata (settling directly to the muxed address fails facilitator event validation); paid requests are verified/settled via the Built on Stellar facilitator (or a clearly-labelled mock verifier when no facilitator key is configured) and return a receipt with the wallet/savings/spend allocation. Replay of a payment proof is rejected. The allocation becomes an **executed** split only via the settler-authorized `sweep_settlement`, which is implemented but deployment-gated (redeployed router + `set_settler` + `NGPAY_SETTLER_SECRET`); receipts claim `executed_split` only on a confirmed sweep tx and otherwise state the allocation-only reason.
- **MCP server:** `npm run mcp` (stdio) or `POST /api/mcp` (JSON-RPC) exposes `fx_guard_status`, `quote_fx`, `list_links`, `get_link`, `create_payment_link`, `pay_link`, `get_balance`, `inspect_vault`, `set_budget` — the same `orbit-service` engine behind Web + Telegram parity.
- **Guardrails:** per-call/daily USD caps, allowlists, human-confirmation threshold, testnet-only enforcement. AI proposes, policy constrains, human owns.

Full guide: [docs/x402-mcp.md](docs/x402-mcp.md). Tests: `npm run test:agent`.
