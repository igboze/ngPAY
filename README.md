<p align="center"><img src="public/brand/logo-on-black.svg" alt="ngPAY Orbit" width="420" /></p>

# ngPAY Orbit — Africa-to-Global Programmable Money OS on Stellar (Protocol 30 "Bell")

> **Money that routes itself. One link. Every destination.**
> Brand identity, logo files, tokens, and claim rules: [`BRAND.md`](./BRAND.md) (mandatory for contributors and AI agents).

**100% Native Stellar Protocol 30 ("Bell") · Full Web App + Telegram Bot & Mini App Parity · Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).**

- **Live Production App (Cloudflare Workers):** https://ngpay-orbit.igbozeigboze.workers.dev
- **Shareable CAP-84 `W...` Live Checkout:** https://ngpay-orbit.igbozeigboze.workers.dev/pay/1001
- **Interactive Telegram Bot Simulator & Webhook:** https://ngpay-orbit.igbozeigboze.workers.dev/telegram

ngPAY Orbit turns Stellar into a unified, self-custodial dollar, Naira FX, yield, and programmable spend operating system for African freelancers, diaspora families, SMEs, and cross-border teams — accessible identically from **Web** and directly inside **Telegram (Telegram Mini App + Bot commands)**.

---

## Why Stellar Protocol 30 ("Bell")?

| Capability | Protocol Feature Used | On-Chain Contract |
| --- | --- | --- |
| **Deterministic Shareable Payment Links** | **CAP-84 `W...` Muxed Contract Addresses** (`MuxedAddress` + native `StrKey.encodeMuxedContract`) + `/pay/[id]` checkouts | `ngpay_router` |
| **Atomic 3-Way Auto-Split Settlement** | 10,000-BPS exact fund conservation across Owner Wallet, Yield Vault, and Spend Sink in 1 Soroban tx | `ngpay_router` |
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
| **`ngpay_router`** | `CBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5VK7L` | [Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5VK7L) · [Stellar Lab](https://lab.stellar.org/r/testnet/contract/CBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5VK7L) | 12,040 bytes |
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
| **`ngpay_oracle_guard` Dual-Oracle Circuit Breaker** | **100% Live on Stellar Testnet** | Live Reflector `XLM` & `EUR` cross-contract reads + live secondary attestations (active non-zero `spread_bps`); `USD/NGN` pulls live spot FX since Reflector Testnet FX covers `EUR/GBP/CHF/CAD/MXN/ARS/BRL/THB/XAU` |
| **`ngpay_policy_vault` + CAP-87 ML-DSA-65 Freeze** | **100% Live on Stellar Testnet** | Full policy lookup (`get_policy`), wallet-signed vault management, real `@noble/post-quantum` FIPS 204 ML-DSA-65 keygen/sign, and verified on-chain `pq_emergency_freeze` |
| **SEP-10 + SEP-24 Interactive Ramp** | **100% Live on Stellar Testnet (`testanchor.stellar.org`)** | Live SEP-10 challenge/sign/JWT + real interactive deposit/withdraw URLs; Mainnet African anchors (LinkIO `NGNC`, Yellow Card, MoneyGram) listed as production adapters requiring Mainnet KYB |
| **Circle CCTP v2 (Domain 27) & NEAR Intents 1Click** | **Live Quotes + Live Iris Sandbox Lookup** | Live NEAR Intents `EXACT_OUTPUT` quotes into Stellar `USDC`/`XLM` + live Circle Iris v2 Sandbox attestation checker; live Mainnet deposit execution uses `NEAR_INTENTS_JWT` |
| **Telegram Bot + Mini App** | **100% Live Engine + Webhook Simulator** | Full `/api/telegram/webhook` + `/telegram` interactive simulator + `Telegram.WebApp` SDK integration across all routes |

---

## License

MIT — Open-source submission for **Stellar Hacks: Full Orbit**.

## Agent Payments: x402 + MCP (Stellar Testnet prototype)

ngPAY Orbit is operable by AI agents, with guardrails. **Testnet prototype — no real funds move; mainnet is refused in code.**

- **x402 paywall:** `GET /api/x402/pay/[linkId]` and `/api/x402/resource` implement the x402 v2 `exact` scheme on `stellar:testnet`. Unpaid requests get HTTP 402 with payment requirements addressed to the Orbit Link's `W...` muxed address; paid requests are verified/settled via the Built on Stellar facilitator (or a clearly-labelled mock verifier when no facilitator key is configured) and return a receipt with the wallet/savings/spend split. Replay of a payment proof is rejected.
- **MCP server:** `npm run mcp` (stdio) or `POST /api/mcp` (JSON-RPC) exposes `fx_guard_status`, `quote_fx`, `list_links`, `get_link`, `create_payment_link`, `pay_link`, `get_balance`, `inspect_vault`, `set_budget` — the same `orbit-service` engine behind Web + Telegram parity.
- **Guardrails:** per-call/daily USD caps, allowlists, human-confirmation threshold, testnet-only enforcement. AI proposes, policy constrains, human owns.

Full guide: [docs/x402-mcp.md](docs/x402-mcp.md). Tests: `npm run test:agent`.
