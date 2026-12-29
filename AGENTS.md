# AGENTS.md — ngPAY Orbit (Stellar Protocol 30 "Bell")

Guidance for autonomous coding agents, reviewers, and human contributors working in this repository.

## Project Overview

**ngPAY Orbit** is a 100% Stellar-native application built on **Protocol 30 ("Bell")** using:
- **Smart Contracts:** Rust + `soroban-sdk = "30.0.0"` (`wasm32v1-none` target, Stellar CLI `>= 30.1.0`)
- **Web App:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, `@stellar/stellar-sdk` v17.5+, `@creit.tech/stellar-wallets-kit` v2.8+
- **Zero Database Dependency:** All core financial state (payment links, split statistics, oracle guard configs, delegated allowance policies, PQ guardian keys) lives directly on Stellar Soroban Testnet.

## Key Commands

```bash
# Rust smart contract tests (all 3 contracts)
cargo test

# Compile optimized Protocol 30 WASM binaries
stellar contract build

# Strict TypeScript check
npx tsc --noEmit

# Live Stellar Testnet smoke suite (CAP-84 codec, Protocol 30 RPC, Reflector, SEP-24, NEAR Intents)
npm run test:smoke

# Production web build & local dev server
npm run build
npm run dev
```

## Contract Architecture & Invariants

1. **`contracts/ngpay_router/src/lib.rs`**
   - Implements **CAP-84 `W...` Muxed Contract Address** routing via `deposit_muxed(payer, muxed_dest: MuxedAddress, asset, amount)`.
   - **Invariant:** `split_wallet_bps + split_yield_bps + split_spend_bps == 10_000`.
   - **Invariant (Exact Fund Conservation):** Any integer division rounding remainder goes deterministically to `owner` (`to_wallet = amount - to_yield - to_spend`).
   - **Security:** `muxed_dest.address()` must equal `env.current_contract_address()`, and `muxed_dest.id()` must be `Some(link_id)`.

2. **`contracts/ngpay_oracle_guard/src/lib.rs`**
   - Implements **SEP-40** cross-contract price queries against Stellar Reflector Oracles (`lastprice`, `decimals`).
   - **Circuit Breakers:** Rejects prices older than `max_age_secs` (`StalePrice`) and spreads exceeding `max_deviation_bps` (`ExcessiveDeviation`) when a secondary oracle or attestation is present.

3. **`contracts/ngpay_policy_vault/src/lib.rs`**
   - Implements **Protocol 27 delegated rolling-window allowances** keyed by `(sponsor, beneficiary)` with optional `merchant_allowlist` and instant `set_frozen`.
   - Implements **Protocol 30 CAP-87 Post-Quantum Emergency Freeze** (`set_pq_guardian` storing a 1,952-byte FIPS 204 `BytesN<1952>` key + `pq_emergency_freeze` invoking native `env.crypto().ml_dsa_65_verify` with a 3,309-byte `BytesN<3309>` signature and domain context `b"ngPAY-PQ-FREEZE-v1"`).

## Live Stellar Testnet Contract IDs

- `ngpay_router`: `CBDIAK7ZDLEA2QN2S542TXWICKL73KSBC4FYC7B2KKD547ASSDE5VK7L`
- `ngpay_oracle_guard`: `CDH2IWVLON6OZAW65LNVR7LJDHBDAJMNUIJU6WATPAFDTCOPGZDAX5LS`
- `ngpay_policy_vault`: `CCRWUI2X7R5RBPGCPJ5UMYDB5IZMAZLOBHTGAZUU6BHORBHZCQVQMBK7`

## Coding & Security Rules

- **Never commit secret keys (`S...`), `.env`, or `.env.local` files.** Local Testnet deployer keys remain exclusively in Stellar CLI's user keystore (`~/.config/stellar/identity/`).
- **Use native `@stellar/stellar-sdk` v17.5+ CAP-84 codecs** (`StrKey.encodeMuxedContract` / `decodeMuxedContract` with a 40-byte payload `[32-byte contractId][8-byte big-endian u64]`, and `Address.fromString(W...)`) rather than ad-hoc Base32 encoders.
- **Keep the repo 100% Stellar-native:** Do not introduce non-Stellar wallet providers or unrelated chain SDKs.
- **Maintain live vs. adapter honesty:** Clearly distinguish live Stellar Testnet executions from Mainnet-only fiat anchors (LinkIO `NGNC`, Yellow Card, MoneyGram).
