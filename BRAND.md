# BRAND.md — ngPAY Orbit Brand Identity

> **For AI agents and contributors:** Read this file before creating or changing
> any user-facing surface — web UI, Telegram Bot/Mini App copy, checkout pages,
> README, pitch/social/marketing assets, icons, or generated images. The rules
> here are mandatory unless the repository owner explicitly overrides them in
> the task. When this file and an older asset disagree, this file wins.
> Engineering rules live in [`AGENTS.md`](./AGENTS.md); this file owns identity,
> design tokens, and claims.

## 1. Brand in one line

**ngPAY Orbit — money that routes itself.**
One link. Every destination.

ngPAY Orbit is an Africa-to-global programmable money OS on Stellar: one
shareable `W...` muxed payment link that atomically auto-splits every incoming
payment across **wallet / yield / spend**, guarded by a dual-oracle FX circuit
breaker and a delegated policy vault with a post-quantum guardian. It works
with full parity on the **Web App and Telegram (Bot + Mini App)** — never
describe it as web-only or Telegram-only.

- **Audience:** African freelancers, diaspora families, SMEs, cross-border teams.
- **Personality:** precise, calm, quietly confident. An orbital control room,
  not a casino. Technical depth, plain-English surface.
- **Pillars** (every message maps to one):
  1. **Route** — one link for every client, everywhere.
  2. **Split** — paid once, split three ways, instantly.
  3. **Guard** — caps, allowlists, circuit breaker, guardian freeze.
  4. **Prove** — don't trust the screenshot; check the ledger.

## 2. Logo — "Orbit Split" (selected identity)

Three arcs — wallet (emerald), yield (mint), spend (amber) — orbiting one
core: the user. The amber satellite dot is the incoming payment joining the
orbit. This is the only approved logo. Do not redraw, restyle, or substitute
it, and do not generate a new logo with an image model.

### Approved files (use these, never recreate)

| File | Use |
| --- | --- |
| `public/brand/logo-dark.svg` | Primary lockup on dark backgrounds (transparent) |
| `public/brand/logo-light.svg` | Primary lockup on light backgrounds (transparent) |
| `public/brand/logo-on-black.svg` | Ready-made dark tile (README, banners) |
| `public/brand/mark.svg` | Mark only, colour — avatars, small spaces, watermarks |
| `public/brand/mark-mono-white.svg` | Mark only, mono white — on emerald/photo/partner lockups |
| `public/brand/mark-mono-black.svg` | Mark only, mono black — print, documents, single-colour |
| `public/brand/app-icon.svg` | App icon / PWA / Telegram profile |
| `public/brand/stacked-dark.svg` | Stacked lockup — square placements, social posts |
| `public/brand/og.svg` | Link-preview artwork (1200×630) |
| `public/icon.svg` | Favicon (do not replace with a different mark) |
| `src/components/BrandMark.tsx` | In-app mark component — use this in React UI |

### Logo rules

- Wordmark casing is always **`ngPAY`** (`ng` lowercase, `PAY` uppercase),
  with **`ORBIT`** as a tracked-out mono suffix. Never `NGPAY`, `NgPay`,
  `ngPay`, or `ng PAY`.
- Clear space on all sides = height of the core dot. Minimum size: lockup
  24px digital / 8mm print; mark alone 16px.
- Never recolour outside the palette, add gradients/shadows/outlines, rotate,
  stretch, crop the arcs, or place the colour mark on a busy image without
  the dark tile.
- In React, render `<BrandMark />`; do not paste new SVG paths for the logo
  into components. In Markdown/HTML, reference the files above.

## 3. Colour tokens

Use these exact values. Emerald = go / money moving. Amber = the satellite:
attention, FX, the one thing to look at (never body text on light).

| Token | Hex | Role |
| --- | --- | --- |
| Orbit Black | `#050908` | Primary background |
| Console | `#0B1210` | Surfaces / panels |
| Signal Emerald | `#10B981` | Primary action, wallet |
| Mint | `#34D399` | Highlights, yield |
| Solar Amber | `#F59E0B` | Accent, spend, FX, warnings |
| Paper | `#F3F7F5` | Light background / text on dark |
| Deep Green | `#06231A` | Ink on light |
| Sage | `#E8EFEA` | Light panels |
| Muted | `#9FB3AA` | Secondary text on dark |

```css
:root {
  --bg: #050908;
  --surface: #0b1210;
  --border: rgba(255, 255, 255, 0.08);
  --emerald: #10b981;
  --mint: #34d399;
  --gold: #f59e0b;
  --paper: #f3f7f5;
  --muted: #9fb3aa;
  --deep: #06231a;
}
```

Ratio: ~70% Orbit Black/Console, 20% Paper/Sage, 8% Emerald, 2% Amber.
Status: success = Emerald, warning = Amber, danger = `#F87171`, external/
explorer link = `#38BDF8` (sparingly). Contrast-safe pairs: Paper on Orbit
Black; Deep Green on Paper/Sage; black text on Emerald buttons; Amber only
on Orbit Black at large/bold sizes. If a design needs a second accent
colour, it is wrong.

## 4. Typography

- **Plus Jakarta Sans** — everything human. Headlines ExtraBold (800),
  tight tracking; body Regular/Medium (400/500).
- **JetBrains Mono** — everything proven: addresses (`W...`/`C...`/`G...`),
  amounts, rates, ledger numbers, eyebrows/labels in tracked-out caps.
  **If it is a number someone might verify, it is mono.**
- Scale: Display 56–84 · H1 40 · H2 28 · Body 16–18 · Caption 13 ·
  Mono label 11–13 with +12% tracking.
- Do not introduce other fonts. Both fonts are already loaded in
  `src/app/layout.tsx` (`--font-jakarta`, `--font-mono`).

## 5. Visual language

- **The Split Bar** is the signature data graphic: any split, anywhere, as
  proportional Emerald/Mint/Amber segments with mono labels
  (e.g. `60 WALLET · 25 YIELD · 15 SPEND`). Reuse it instead of pie charts.
- **Orbit rings:** thin concentric rings with one amber satellite dot for
  backgrounds, covers, loading states. The satellite may travel the ring;
  never spin the logo itself.
- **Glass console panels:** dark gradient, 1px white/8 border, emerald radial
  glow top-left, amber glow bottom-right (see `.orbit-card` in
  `src/app/globals.css`).
- **Icons:** Lucide line icons only, 1.5–2px stroke. No emoji as UI icons.
- **Imagery:** real African freelancers/teams at work, natural light. No
  stock "crypto coins", no globes with padlocks, no generic fintech gradients.

## 6. Voice and copy

Plain English first, protocol name second. Lead with the user outcome, prove
it with the mechanism, link the ledger.

- ✅ "One payment link that splits itself — powered by Stellar's new `W...`
  muxed addresses (CAP-84)."
- ❌ "Leveraging CAP-84 muxed contract addresses to revolutionise payments!!!"
- ✅ "Live USD/NGN with a dual-oracle circuit breaker. If the feeds disagree,
  it stops — it doesn't guess."
- ❌ "Best FX rates guaranteed."

Approved lines (reuse verbatim where they fit):

- Primary: **"Money that routes itself."**
- Product: **"One link. Every destination."**
- Proof: **"Don't trust the screenshot. Check the ledger."**
- Descriptor: **"Africa-to-global programmable money, built on Stellar."**

Naming architecture: **ngPAY Orbit** (master) → **Orbit Links** (`W...`
payment links / `/pay/[id]` checkout) · **Orbit Vault** (policy, allowances,
guardian) · **Orbit Rails** (FX, CCTP, SEP-24) · **FX Guard** (oracle
circuit breaker). "Built on Stellar" is an endorsement line set smaller than
the logo, never merged into the mark.

## 7. Claims — live vs. not-yet (non-negotiable)

- Always label the environment. The three Soroban contracts and the flows
  proven in the README are **live on Stellar Testnet**. Mainnet fiat anchors,
  CCTP mainnet execution, and NEAR Intents mainnet swaps are
  **adapter-stage** until the README says otherwise.
- Never advertise an adapter-stage or planned capability as usable today,
  in UI copy, bot messages, README, decks, or social posts.
- Direction matters: say who sends, who receives, in which currency.
  Sending ≠ receiving; testnet proof ≠ mainnet availability.
- Prefer verifiable proof (contract IDs, explorer links, ledger numbers in
  mono) over adjectives. No "guaranteed", "revolutionary", or yield promises.

## 8. Surface checklist (agents: verify before shipping)

- [ ] Logo is an approved file or `<BrandMark />`; casing is `ngPAY Orbit`.
- [ ] Colours/fonts come from the tokens above; numbers/addresses are mono.
- [ ] Web and Telegram copy say the same thing (parity) and neither surface
      is described as the only one.
- [ ] Every capability claim is labelled Testnet-live vs. mainnet-adapter.
- [ ] Splits are shown with the Split Bar; status colours follow §3.
- [ ] Favicon/app icon/OG still point at `public/icon.svg`,
      `public/brand/app-icon.svg`, `public/brand/og.svg`.
- [ ] No new logo, font, accent colour, or emoji icon was introduced.
