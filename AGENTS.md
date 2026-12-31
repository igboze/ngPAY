# AGENTS.md — ngPAY Orbit (Stellar Protocol 30 "Bell")

Guidance for autonomous coding agents, reviewers, and human contributors working in this repository.

## Project Overview

**ngPAY Orbit** is a 100% Stellar-native application built on **Protocol 30 ("Bell")** with **100% Web App ↔ Telegram Bot + Mini App parity**:
- **Smart Contracts:** Rust + `soroban-sdk = "30.0.0"` (`wasm32v1-none` target, Stellar CLI `>= 30.1.0`)
- **Web App & Telegram Mini App:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, `@stellar/stellar-sdk` v17.5+, `@creit.tech/stellar-wallets-kit` v2.8+, `@noble/post-quantum` (FIPS 204 ML-DSA-65), `Telegram.WebApp` SDK
- **Telegram Bot Engine:** Shared `src/lib/orbit-service.ts` + `src/lib/telegram-bot.ts` backing `/api/telegram/webhook`, `/api/telegram/setup`, and `/telegram` interactive simulator
- **Zero Database Dependency:** All core financial state lives directly on Stellar Soroban Testnet.

## Key Commands

```bash
# Rust smart contract tests (all 3 contracts)
cargo test

# Compile optimized Protocol 30 WASM binaries
stellar contract build

# Strict TypeScript check
npx tsc --noEmit

# 7-part live smoke suite (CAP-84, FIPS 204 ML-DSA-65, Protocol 30 RPC, Dual-Oracle, SEP-10/24, NEAR Intents, Telegram parity)
npm run test:smoke

# Production web build & local dev server
npm run build
npm run dev
```

## Architecture & Invariants

1. **Single Source of Truth (`src/lib/orbit-service.ts`)**
   - Every Web API route (`/api/health`, `/api/oracles`, `/api/router`, `/api/vault`, `/api/sep24`, `/api/bridge`, `/api/wallet`) AND the Telegram Bot engine (`src/lib/telegram-bot.ts`) MUST call `src/lib/orbit-service.ts` so Web and Telegram stay 100% identical with zero drift.
2. **Real Signing Architecture (`/api/tx` + `WalletProvider.tsx`)**
   - `POST /api/tx` prepares unsigned simulated Soroban XDR (`prepareContractCallXdr`) and submits client-signed XDR (`submitSignedTransactionXdr`).
   - `WalletProvider` signs seamlessly via either `@creit.tech/stellar-wallets-kit` (Freighter, xBull, Albedo, Lobstr) OR the browser/Telegram Testnet-only Demo Signer.
3. **Contract Invariants**
   - `ngpay_router`: `LinkMode` is an integer enum (`PayForMe = 0`, `FreelancerInvoice = 1`, `GroupPool = 2`) -> always encode with `linkModeScVal()` (`xdr.ScVal.scvU32`). `split_wallet_bps + split_yield_bps + split_spend_bps == 10_000`.
   - `ngpay_oracle_guard`: Enforces `max_age_secs` (`StalePrice`) and `max_deviation_bps` (`ExcessiveDeviation`) across Reflector SEP-40 primary + secondary attestation.
   - `ngpay_policy_vault`: Enforces true rolling-window caps (per-spend log; each spend ages out one period after it happens), optional merchant allowlist, and genuine NIST FIPS 204 ML-DSA-65 emergency freeze (`env.crypto().ml_dsa_65_verify` with context `b"ngPAY-PQ-FREEZE-v1"`). `create_allowance` refuses to overwrite an existing policy (`update_allowance` preserves spent/frozen/balance). Freeze messages are the bound single-use v2 format `FREEZE:v2:{contractId}:{sponsor}:{beneficiary}:{nonce}:{expiry}:{reason}` (`src/lib/pq.ts` must match the contract exactly; nonce consumed on-chain). NOTE: these enforcements need the updated contract redeployed — the currently deployed Testnet vault predates them; `/api/tx` enforces message binding/expiry API-side meanwhile. See `docs/threat-model.md` §4.

## Live Stellar Testnet Contract IDs

- `ngpay_router`: `CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP`
- `ngpay_oracle_guard`: `CDH2IWVLON6OZAW65LNVR7LJDHBDAJMNUIJU6WATPAFDTCOPGZDAX5LS`
- `ngpay_policy_vault`: `CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7`

## Coding & Security Rules

- **Never commit secret keys (`S...`), bot tokens, `.env`, or `.env.local` files.**
- **Use native `@stellar/stellar-sdk` v17.5+ CAP-84 codecs** (`StrKey.encodeMuxedContract` / `decodeMuxedContract` with 40-byte payload, `Address.fromString(W...)`).
- **Keep the repo 100% Stellar-native:** No non-Stellar wallet providers or unrelated chain SDKs.

## Brand Identity (mandatory for all user-facing work)

- **Read [`BRAND.md`](./BRAND.md) before creating or changing any user-facing surface** — Web UI, Telegram Bot/Mini App copy, `/pay/[id]` checkout, README, icons, social/pitch/marketing assets, or generated images. Its rules are mandatory unless the repository owner explicitly overrides them in the task.
- **Logo:** the selected identity is **"Orbit Split"** (three arcs — wallet/yield/spend — orbiting one core). Use only the approved files in `public/brand/` (`logo-dark.svg`, `logo-light.svg`, `mark.svg`, mono marks, `app-icon.svg`, `stacked-dark.svg`, `og.svg`), `public/icon.svg` for the favicon, and `<BrandMark />` (`src/components/BrandMark.tsx`) in React UI. Never redraw, restyle, recolour, or AI-generate a replacement logo, and never paste new logo SVG paths into components.
- **Name/casing:** always **ngPAY Orbit** (`ng` lowercase, `PAY` uppercase, `ORBIT` tracked-out mono suffix). Tagline: "Money that routes itself. One link. Every destination."
- **Tokens:** Orbit Black `#050908`, Console `#0B1210`, Signal Emerald `#10B981`, Mint `#34D399`, Solar Amber `#F59E0B`, Paper `#F3F7F5`. Type: Plus Jakarta Sans for humans, JetBrains Mono for anything verifiable (addresses, amounts, rates, ledger numbers). Do not introduce other fonts or accent colours.
- **Claims honesty:** label every capability **live on Stellar Testnet** vs. **mainnet adapter** (anchors, CCTP execution, NEAR swaps). Never advertise adapter-stage features as usable today, and keep Web ↔ Telegram parity in copy as well as code — never describe ngPAY Orbit as web-only or Telegram-only.
- Before shipping a user-facing change, run the checklist in `BRAND.md` §8.

## Agent Payments Surface (x402 + MCP, testnet prototype)

- **Read [`docs/x402-mcp.md`](./docs/x402-mcp.md) before touching agent payments.** Endpoints: `/api/x402/resource`, `/api/x402/pay/[linkId]` (x402 v2 exact scheme, `stellar:testnet`), `/api/mcp` (JSON-RPC) and `npm run mcp` (stdio). Core logic: `src/lib/agent-payments.ts` (pure, tested), `src/lib/x402-handler.ts`, `src/lib/mcp-tools.ts` — tools MUST call `orbit-service` like every other surface.
- **Guardrails are invariants, not options:** testnet-only enforcement (refuse mainnet config), per-call/daily caps, allowlists, human-confirmation threshold, replay protection. Never weaken them for a demo; never log or commit facilitator keys or secret keys.
- **Claims honesty:** mock mode must stay labelled mock (no fabricated tx hashes); executed split via `sweep_settlement` is proven on Testnet (router `CBRYSXECPK33JX227ETAXRY73HCTCQD2VGMZSYPVJG6HPNTGNPB5VYBP`, sweep tx `d1efb06dbbf1cf95d4660a054ba5832ca19935481fa11b6d5db4550f9d7ecd26`); in the deployed app it is live only after this branch deploys with `NGPAY_SETTLER_SECRET` set — receipts must stay allocation-only until then. See `docs/x402-mcp.md`.
- **Hardening invariants:** MCP HTTP requires `Authorization: Bearer <MCP_API_KEY>`; write tools fail closed when the key is unset; reads need auth unless `MCP_PUBLIC_READS=true`; `/api/mcp` and `/api/x402/*` are rate limited. Replay/spend state goes through `src/lib/agent-store.ts` (`AgentStoreDO` Durable Object exported from `worker/index.ts` > `AGENT_STORE` KV fallback > warned in-process fallback) — never add new in-process ledgers, never cache DO stubs across requests (Workers I/O objects are request-bound), and never rename the DO class without a `renamed` export entry. Value-moving handlers reserve before settlement and confirm/release after (`reserveAgentPayment`). Stdio MCP is local-trust.
- **Sweep recovery:** a failed/unconfirmed/unconfigured sweep after settlement persists a pending record (`src/lib/sweep-recovery.ts`, `AGENT_STORE` KV, labelled memory fallback) keyed by the idempotent `settlementRef`; retries always reuse the same ref (`already_swept` = terminal success). `/api/admin/sweep-recovery` is operator-only: Bearer `NGPAY_ADMIN_API_KEY`, fail-closed when unset, no public access ever. Auto-retry on paid x402 requests stays bounded (one oldest pending, cooldown + attempt cap). See `docs/x402-mcp.md` "Sweep recovery".
- Tests: `npm run test:agent` (chains `test:recovery`) and `npm run test:store` must pass for changes in this surface.
