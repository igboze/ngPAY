# ngPAY — Africa-to-Global Virtual Cards, Naira Ramp & Solana Trading OS

Built for the **Vibed Solana Hackathon** across all four tracks (**Cards**, **Social Trading**, **Bring Users to Solana**, and **Community Choice**).

## What ngPAY Combines in One Unified Product

1. **Virtual Cards Hub (`/cards`) — Vibed White-Label Cards API**
   - **Online Virtual Card (`$10.05`, `$5` min, instant, no phone):** Built for ChatGPT, Cursor, AWS, Vercel, Meta/Google Ads, and global online stores.
   - **Tap-to-Pay Virtual Card (`$20.10`, `$10` first load, Apple Pay & Google Pay):** Mobile `wallet_link` + desktop QR provisioning, live activation polling, single-use `details_url` / `?reveal=true`, live 3-D Secure OTP panel, and instant Freeze/Unfreeze.
   - Zero card-secret storage in DB or logs.

2. **Any-Chain Bridge (`/fund?tab=bridge`) — NEAR Intents 1Click (`EXACT_OUTPUT`)**
   - Move USDT/USDC/tokens from **Tron (TRC-20), BSC (BEP-20), Base, Arbitrum, Polygon, Ethereum, TON, BTC, NEAR** — or straight from Binance/Bybit/multi-chain trading bots — into exact Solana USDC to fund virtual cards with zero SOL gas required.

3. **NGN On/Off-Ramp (`/fund?tab=naira`) — PAJ Cash Direct Production (`paj_ramp`)**
   - Deposit Naira (₦) via Nigerian bank transfer (NIBSS NIP) into Solana USDC to fund virtual cards or trade.
   - Verify any Nigerian NUBAN bank account (`getBanks` + `resolveBankAccount`) and cash out Solana USDC straight to Naira.

4. **Unified Shareable Links (`/p/[slug]` & Solana Blinks `/api/actions/[slug]`)**
   - **Pay-for-Me / Diaspora Sponsor Links**, **Freelancer Invoices (with Wallet/Card/NGN auto-split)**, and **Shared Group Virtual Card Pools** payable via Solana Pay, Solana Blinks (X), or any chain via NEAR Intents.

5. **Trade & Save Terminal + "Trade with Naira (₦)" (`/trade`) — Vibed White-Label Terminal API**
   - Live charts (`lightweight-charts`), **Tokenized US Stocks (`stock: true`)**, Trending/New Solana tokens, and pinned **`$NGPAY`**.
   - **Buy with `NGN ₦` or `USDC`** + **3-Way Sell Payout** (Solana Wallet / 1-click Profit → Virtual Card / Cash Out → ₦ Bank) + shareable PNG Flex Receipt export.

6. **`@ngPAY_bot` Telegram Companion (`/api/telegram/webhook`)**
   - Instant 3-D Secure OTP push (`card.otp`), real-time spend/decline alerts (`card.transaction`) with **1-tap Freeze**, and a 1-click deep-link funnel (`https://t.me/ngPAY_bot?start=from_bot`) to onboard existing multi-chain trading-bot users onto Solana.

---

## Local Development Setup

```bash
# 1. Start local PostgreSQL via Docker
docker compose up -d

# 2. Copy and fill environment variables
cp .env.example .env

# 3. Push schema & generate Prisma client
npx prisma db push

# 4. Run automated smoke tests
npm run test:smoke

# 5. Start local dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Deploying to Railway (with Managed Postgres)

1. Provision project & Postgres:
   ```bash
   railway init --name ngPAY
   railway add --database postgres --json
   railway add --service ngpay-web --json
   ```
2. Set environment variables from `.env.example` on `ngpay-web` (link `DATABASE_URL=${{Postgres.DATABASE_URL}}`).
3. Deploy:
   ```bash
   railway up
   ```
4. Register webhooks once your Railway HTTPS domain is live:
   - **Vibed Dashboard (`vibed.cards/developers`):** `https://<domain>/api/webhooks/vibed`
   - **PAJ Cash:** Automatically sent per order as `https://<domain>/api/webhooks/paj`
   - **Telegram Bot:**
     ```bash
     curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
       -H "Content-Type: application/json" \
       -d '{"url":"https://<domain>/api/telegram/webhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>"}'
     ```
