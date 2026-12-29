# ngPAY Orbit — Africa-to-Global Programmable Money OS on Stellar (Protocol 30 "Bell")

**Built 100% natively on Stellar Soroban SDK `30.0.0` (Protocol 30 "Bell") for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).**

ngPAY Orbit turns Stellar into a unified, self-custodial dollar, Naira FX, yield, and programmable spend operating system for African freelancers, diaspora families, SMEs, and cross-border teams. Instead of juggling fragmented off-ramps, single-point-of-failure hot wallets, and opaque exchange rates, users share deterministic **Protocol 30 CAP-84 `W...` Muxed Contract payment links** that atomically route every incoming deposit across their wallet, yield vault, and spend sink — protected by a **SEP-40 Dual-Oracle FX Circuit Breaker** and a **Delegated Allowance Vault** with a **Protocol 30 CAP-87 Post-Quantum ML-DSA-65 Guardian**.

---

## Why Stellar Protocol 30 ("Bell")?

| Capability | Protocol Feature Used | On-Chain Contract |
| --- | --- | --- |
| **Deterministic Shareable Payment Links** | **CAP-84 `W...` Muxed Contract Addresses** (`MuxedAddress` + native `StrKey.encodeMuxedContract`) | `ngpay_router` |
| **Atomic 3-Way Auto-Split Settlement** | 10,000-BPS exact fund conservation across Owner Wallet, Yield Vault, and Spend Sink in 1 Soroban tx | `ngpay_router` |
| **Manipulation-Resistant FX & Crypto Quotes** | **SEP-40 Cross-Contract Reflector Oracle** reads + staleness & max-deviation circuit breaker | `ngpay_oracle_guard` |
| **Family / Team / AI-Agent Spend Caps** | **Protocol 27 Delegated Rolling-Window Allowance** with merchant allowlists & 1-tap freeze | `ngpay_policy_vault` |
| **Quantum-Safe Emergency Vault Lock** | **CAP-87 Native Post-Quantum `env.crypto().ml_dsa_65_verify`** (FIPS 204, 1,952-byte pubkey / 3,309-byte sig) | `ngpay_policy_vault` |
| **Global Liquidity & Cash Rails** | **Circle CCTP v2 (Domain 27)**, **SEP-1 / SEP-24 Anchors**, and **NEAR Intents 1Click -> Stellar** | Web App (`/rails`) |

---

## Quick Start (1-Command Local Setup — Zero Database Required)

All core state lives on-chain on Stellar Testnet via Soroban RPC and Horizon, so reviewers and judges can run the full application locally with **no Postgres setup and no API keys**:

```bash
git clone https://github.com/igboze/ngPAY.git
cd ngPAY
npm install
npm run dev
```

Open **http://localhost:3000** in your browser.
- Click **"Create Testnet Demo Wallet"** in the top bar (auto-funds via Friendbot) or connect **Freighter / xBull / Albedo / Lobstr** via `@creit.tech/stellar-wallets-kit` v2.
- All 3 deployed Stellar Testnet Contract IDs are pre-configured in [`src/lib/stellar-config.ts`](src/lib/stellar-config.ts) (overridable via `.env.local` using [`.env.example`](.env.example)).

### Run Automated Verification Suites

```bash
# 1. Soroban Rust unit tests (all 3 contracts, including CAP-84 W... split & CAP-87 ML-DSA-65 verification)
cargo test

# 2. TypeScript strict typecheck + live Stellar Testnet smoke tests
npx tsc --noEmit && npm run test:smoke

# 3. Build optimized Protocol 30 WASM contracts (requires rustup target add wasm32v1-none & stellar-cli >= 30.1.0)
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
| **Deploy `ngpay_router`** | Protocol 30 CAP-84 muxed payment splitter | [`d1d3da50...7c591`](https://stellar.expert/explorer/testnet/tx/d1d3da5030240a8552ac6e72d2f286dedf787f24d51604d2171665b73d47c591) |
| **Deploy `ngpay_oracle_guard`** | SEP-40 dual-oracle circuit breaker | [`6c8b485e...8fb69`](https://stellar.expert/explorer/testnet/tx/6c8b485e80ee1294cf77a4368a3700a2b0c62bdafcbb41f72da6808d5338fb69) |
| **Deploy `ngpay_policy_vault`** | Rolling-window allowance + CAP-87 ML-DSA-65 | [`f67f098d...924bb`](https://stellar.expert/explorer/testnet/tx/f67f098d535aa31ff757b7f8fc6f819912dd5bbb22c4a2b8960207077cf924bb) |
| **Oracle Guard Init + Feeds** | Configured live Reflector CEX (`XLM`) & FX (`EUR`) feeds | [`4419f73a...44a40`](https://stellar.expert/explorer/testnet/tx/4419f73aec5f58e723e923094845c4e92096e4eda240bd94d88bf92ec2644a40) · [`40bdd003...31a3d`](https://stellar.expert/explorer/testnet/tx/40bdd003bba97490778a3a92162dae1e0088ab91c8155d8cf0227e9cac531a3d) · [`fdd3e32c...2864f`](https://stellar.expert/explorer/testnet/tx/fdd3e32cedea4e167b0418fa29d909dda9604ec2c3eb38ba22a55961daa2864f) |
| **Register Payment Link `#1001`** | `"Lagos Freelance USD"` — 60% Owner / 25% Yield / 15% Spend | [`65339e5d...4ff3d`](https://stellar.expert/explorer/testnet/tx/65339e5db89bddfd41e770198ba7f705eb1cfa4cc31c419b8b7e4e50cad4ff3d) |
| **CAP-84 `W...` Muxed Auto-Split** | Paid **100 XLM** to **`WBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5UAAAAAAAAAAD5FGYI`** -> atomically split 60 / 25 / 15 XLM | [`3ad6a5f0...36229`](https://stellar.expert/explorer/testnet/tx/3ad6a5f000ca631dff15c7c1d211b2b7581f9f99e83f98d19a3298c1b9d36229) |
| **Create Allowance Policy** | Funded **250 XLM**, 100 XLM / 24h cap, allowlisted merchant | [`cca518c6...5d48b2`](https://stellar.expert/explorer/testnet/tx/cca518c614c01291332d9f80f343e441c0cacab55115456681f86c8fa55d48b2) |
| **Delegated Spend Execution** | Beneficiary spent **40 XLM** to allowlisted merchant (60 XLM window remaining) | [`72d6dccc...5182a`](https://stellar.expert/explorer/testnet/tx/72d6dcccb191840078af6ca874d1954f2b04a3fff735cf32cbe05702c765182a) |
| **Register CAP-87 PQ Guardian** | Stored 1,952-byte FIPS 204 **ML-DSA-65** guardian public key on-chain | [`e552b0c2...a6bf6`](https://stellar.expert/explorer/testnet/tx/e552b0c237700e006e86786a31649bf83e583f57bd35bdb9c01ca5d38d0a6bf6) |

---

## System Architecture

```mermaid
flowchart LR
    User["User / Diaspora / Freelancer\n(Freighter, xBull, Albedo, Demo Wallet)"]
    UI["Next.js 15 App Router UI\n(Dashboard, Links, Policy Vault, Rails)"]

    subgraph Stellar["Stellar Protocol 30 ('Bell') Testnet"]
        Router["ngpay_router\n(CAP-84 W... Muxed Auto-Split)"]
        OracleGuard["ngpay_oracle_guard\n(SEP-40 Dual-Oracle Circuit Breaker)"]
        PolicyVault["ngpay_policy_vault\n(Rolling Allowance + CAP-87 ML-DSA-65)"]
        Reflector["Reflector SEP-40 Oracles\n(CEX + FX On-Chain Feeds)"]
        CCTP["Circle CCTP v2\n(Stellar Domain 27)"]
    end

    subgraph ExternalRails["Interoperability & Fiat Rails"]
        SEP24["SEP-1 / SEP-24 Anchors\n(testanchor.stellar.org + Africa Directory)"]
        Near1Click["NEAR Intents 1Click API\n(Tron/BSC/Base/ETH/SOL -> Stellar)"]
    end

    User --> UI
    UI --> Router
    UI --> OracleGuard
    UI --> PolicyVault
    OracleGuard --> Reflector
    UI --> CCTP
    UI --> SEP24
    UI --> Near1Click
```

---

## Transparency: What Is Live on Stellar Testnet vs. Mainnet Production Adapters

In accordance with Stellar Hacks judging standards, here is an exact breakdown of live execution vs. Mainnet-only production integrations:

| Feature | Status in This Repo | Technical Details |
| --- | --- | --- |
| **`ngpay_router` CAP-84 `W...` Muxed Auto-Split** | **100% Live on Stellar Testnet** | Deployed Soroban v30 contract (`CBDIAK...VK7L`), real `StrKey.encodeMuxedContract` codec, real atomic 3-way XLM/SAC splits on Testnet |
| **`ngpay_oracle_guard` SEP-40 Dual-Oracle Guard** | **100% Live on Stellar Testnet** | Deployed Soroban v30 contract (`CDH2IW...X5LS`), live cross-contract `lastprice()` calls into Reflector CEX (`XLM`) & FX (`EUR`) oracles |
| **`ngpay_policy_vault` Allowances + CAP-87 ML-DSA-65** | **100% Live on Stellar Testnet** | Deployed Soroban v30 contract (`CCRWUI...MBK7`), live rolling-window spend + merchant allowlist + native `ml_dsa_65_verify` host function |
| **USD/NGN FX Rate Feed** | **Live Spot + On-Chain Reflector** | Reflector Testnet FX currently lists `EUR, GBP, CHF, CAD, MXN, ARS, BRL, THB, XAU` (read live on-chain); `USD/NGN` pulls live spot FX from `open.er-api.com` with `ngpay_oracle_guard.push_secondary_attestation` ready for on-chain NGN attestation |
| **SEP-1 / SEP-24 Interactive Cash Rails** | **Live Discovery on Testnet (`testanchor.stellar.org`)** | Live `/.well-known/stellar.toml` & `/sep24/info` discovery on `testanchor.stellar.org`; Mainnet Nigerian/African anchors (LinkIO `NGNC`, Yellow Card, MoneyGram) are wired as a production adapter directory requiring Mainnet KYB credentials |
| **Circle CCTP v2 (Domain 27)** | **Live Testnet Contracts Indexed** | Official Stellar Testnet Domain 27 `TokenMessengerMinter`, `MessageTransmitter`, and `CctpForwarder` addresses integrated for cross-chain USDC settlement |
| **NEAR Intents 1Click -> Stellar** | **Live Quote API** | Live cross-chain token & route discovery from `1click.chaindefuser.com` (24 origin tokens -> Stellar `USDC` / `XLM`); live Mainnet swap execution requires a production `NEAR_INTENTS_JWT` |

---

## Repository Structure

```text
ngPAY/
├── Cargo.toml                         # Rust workspace (soroban-sdk = "30.0.0")
├── contracts/
│   ├── ngpay_router/src/lib.rs        # CAP-84 W... muxed address router + atomic 3-way split + unit tests
│   ├── ngpay_oracle_guard/src/lib.rs  # SEP-40 Reflector dual-oracle + staleness/deviation guard + unit tests
│   └── ngpay_policy_vault/src/lib.rs  # Delegated rolling allowance + CAP-87 ML-DSA-65 guardian + unit tests
├── src/
│   ├── lib/
│   │   ├── stellar-config.ts          # Testnet/Mainnet config, live Contract IDs, Reflector, CCTP v2
│   │   ├── muxed.ts                   # Native Protocol 30 CAP-84 W... StrKey & ScVal codec + SEP-0007
│   │   ├── soroban-client.ts          # Soroban RPC simulate/invoke, Reflector SEP-40 reads, Horizon, Friendbot
│   │   ├── sep24.ts                   # Live SEP-1 stellar.toml & SEP-24 /info anchor discovery
│   │   └── near-intents-stellar.ts    # NEAR Intents 1Click API targeting Stellar USDC/XLM
│   ├── app/
│   │   ├── page.tsx                   # Orbit Command Center (live wallet, Reflector FX, contract proofs)
│   │   ├── links/page.tsx             # CAP-84 W... Payment Links, QR codes, live 1-click Testnet auto-split
│   │   ├── vault/page.tsx             # Delegated Policy Vault, rolling budgets, CAP-87 ML-DSA-65 Guardian
│   │   ├── rails/page.tsx             # SEP-24 Anchor discovery, Circle CCTP v2 (Domain 27), NEAR Intents
│   │   └── api/                       # Next.js route handlers (/health, /oracles, /router, /vault, /sep24, /bridge, /wallet)
│   └── components/                    # OrbitShell navigation & Stellar Wallets Kit v2 provider
├── scripts/smoke-test.ts              # End-to-end live Stellar Testnet verification suite
├── railway.json                       # One-click Railway deployment configuration
└── AGENTS.md                          # Engineering guide & contract invariants for contributors/agents
```

---

## License

MIT — Open-source submission for **Stellar Hacks: Full Orbit**.
