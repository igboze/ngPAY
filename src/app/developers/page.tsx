import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, Code2, ShieldCheck, Bot, FileSearch } from "lucide-react";
import {
  STELLAR_CONFIG,
  stellarExpertContractUrl,
  stellarExpertTxUrl,
} from "@/lib/stellar-config";

export const metadata: Metadata = {
  title: "Developers — contracts, proof & agent payments",
  description:
    "ngPAY Orbit technical proof: Stellar Protocol 30 contracts, CAP-84 muxed links, CAP-87 post-quantum freeze, x402/MCP agent payments, and executed-split transactions on Stellar Testnet.",
};

const CONTRACTS = [
  {
    name: "ngpay_router",
    role: "Orbit Links: CAP-84 W... muxed addresses, deposit_muxed atomic 3-way split (wallet/savings/spend, bps sum to 10,000), settler-authorized idempotent sweep_settlement for x402 settlements.",
    id: STELLAR_CONFIG.contracts.router,
  },
  {
    name: "ngpay_oracle_guard",
    role: "FX Guard: SEP-40 Reflector primary feed + secondary attestation, max_age_secs staleness check and max_deviation_bps circuit breaker. Quotes pause on disagreement.",
    id: STELLAR_CONFIG.contracts.oracleGuard,
  },
  {
    name: "ngpay_policy_vault",
    role: "Orbit Vault: delegated budgets, rolling-window caps, optional merchant allowlist, CAP-87 ML-DSA-65 (FIPS 204) pq_emergency_freeze via env.crypto().ml_dsa_65_verify.",
    id: STELLAR_CONFIG.contracts.policyVault,
  },
];

const PROOF: Array<{
  label: string;
  detail: string;
  hash: string | null;
  hashLabel: string;
}> = [
  {
    label: "Executed split — XLM sweep_settlement",
    detail:
      "10 XLM settled into the router, swept 60/25/15: destinations +6 / +2.5 / +1.5 XLM, router back to 0, replay of the same settlement_ref rejected on-chain.",
    hash: "d1efb06dbbf1cf95d4660a054ba5832ca19935481fa11b6d5db4550f9d7ecd26",
    hashLabel: "d1efb06d…ecd26",
  },
  {
    label: "Executed split — USDC sweep_settlement (link 1002)",
    detail:
      "1 USDC into the router, swept to 0.60 / 0.25 / 0.15 USDC across trustlined destinations. x402 settles USDC, so link asset and trustlines must match.",
    hash: "22674c12586bc3540cafdbcf8e41af3341fcc536dedffcb2222244f3e45a9302",
    hashLabel: "22674c12…9302",
  },
  {
    label: "Live executed split — x402 payment, deployed app",
    detail:
      "$0.10 testnet x402 payment to USDC link 1002 returned settlement: executed_split; destinations +0.06 / +0.025 / +0.015 USDC; replay rejected 409. Settlement tx 36da039f…5619a6.",
    hash: "ccf7481084ec59ec6ddb704926cffd9b27dcc0c2c46baca3503ba90f1ad12cc6",
    hashLabel: "ccf74810…12cc6 (sweep)",
  },
  {
    label: "Sweep recovery — stranded settlement recovered",
    detail:
      "A settlement whose sweep initially failed was persisted as a pending record and recovered by retrying sweep_settlement with the same idempotent settlementRef (already_swept is terminal success). Recovery executed by the operator via the admin endpoint.",
    hash: "b8f0460ca4c18f2cc0f53ef1ba84c8029ca51ab9d8b15d1f1557414dcd46badd",
    hashLabel: "b8f0460c…6badd (recovery sweep)",
  },
  {
    label: "CAP-84 atomic split — deposit_muxed",
    detail:
      "100 XLM paid to link 1001's W... muxed address, split 60 / 25 / 15 in the same transaction. This is the direct checkout / judge-demo path.",
    hash: "65339e5db89bddfd41e770198ba7f705eb1cfa4cc31c419b8b7e4e50cad4ff3d",
    hashLabel: "65339e5d…4ff3d",
  },
  {
    label: "CAP-87 ML-DSA-65 emergency freeze",
    detail:
      "Real FIPS 204 ML-DSA-65 key (1,952-byte pubkey) bound to the vault; 3,309-byte signature verified on-chain by native ml_dsa_65_verify, emitting PqEmergencyLocked without a sponsor Ed25519 signature.",
    hash: "acb04f21644196fdc29ec4d7c1feb2f4d3a0672ddf5ec8b2524a07af1cea1af4",
    hashLabel: "acb04f21…1af4",
  },
];

const DOCS = [
  { label: "GitHub — igboze/ngPAY", href: "https://github.com/igboze/ngPAY" },
  { label: "README — architecture & proof table", href: "https://github.com/igboze/ngPAY#readme" },
  { label: "docs/x402-mcp.md — agent payments", href: "https://github.com/igboze/ngPAY/blob/main/docs/x402-mcp.md" },
  { label: "docs/threat-model.md", href: "https://github.com/igboze/ngPAY/blob/main/docs/threat-model.md" },
  { label: "docs/mainnet-corridor.md", href: "https://github.com/igboze/ngPAY/blob/main/docs/mainnet-corridor.md" },
  { label: "BRAND.md — identity & claims rules", href: "https://github.com/igboze/ngPAY/blob/main/BRAND.md" },
];

function SectionTitle({
  icon: Icon,
  children,
}: {
  icon: typeof Code2;
  children: React.ReactNode;
}) {
  return (
    <h2 className="text-lg font-bold text-[#F3F7F5] flex items-center gap-2">
      <Icon className="w-5 h-5 text-[#10B981]" />
      {children}
    </h2>
  );
}

export default function DevelopersPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">Developers &amp; judges</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          The technical proof, in one place.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          ngPAY Orbit is built natively on{" "}
          <strong className="text-[#F3F7F5]">Stellar Protocol 30 (&ldquo;Bell&rdquo;)</strong>:
          Soroban contracts in Rust (<span className="font-mono">soroban-sdk 30.0.0</span>),
          a Next.js web app and Telegram Bot + Mini App sharing one engine
          (<span className="font-mono">src/lib/orbit-service.ts</span>) so the
          surfaces cannot drift. This page is the single home for contracts,
          addresses, protocol features and transaction proof — consumer pages
          stay jargon-free and link here.
        </p>
        <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/35 px-4 py-3 text-xs leading-relaxed text-[#9FB3AA]">
          <strong className="text-[#F59E0B]">Testnet honesty:</strong> every
          contract and transaction below is live on{" "}
          <strong className="text-[#F3F7F5]">Stellar Testnet</strong> with
          valueless test assets. Mainnet fiat anchors (SEP-24 partners),
          Circle CCTP mainnet execution and NEAR Intents mainnet swaps are{" "}
          <strong className="text-[#F3F7F5]">adapter-stage</strong> — quoted
          or previewed, never presented as usable today. Mock x402 mode is
          labelled mock and never fabricates a tx hash.
        </div>
      </div>

      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <SectionTitle icon={Code2}>Contracts — live on Stellar Testnet</SectionTitle>
        <div className="space-y-3">
          {CONTRACTS.map((c) => (
            <div key={c.name} className="rounded-xl bg-[#050908] border border-white/[0.08] p-4 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-mono font-bold text-sm text-[#F3F7F5]">{c.name}</span>
                <a
                  href={stellarExpertContractUrl(c.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-xs text-[#38BDF8] hover:underline inline-flex items-center gap-1 break-all"
                >
                  {c.id}
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              </div>
              <p className="text-xs text-[#9FB3AA] leading-relaxed">{c.role}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-[#9FB3AA] leading-relaxed">
          Seeded demo links: <span className="font-mono text-[#F3F7F5]">1001</span>{" "}
          (XLM SAC, 60/25/15 — checkout + judge demo) and{" "}
          <span className="font-mono text-[#F3F7F5]">1002</span> (USDC SAC,
          60/25/15 — x402 default, destinations USDC-trustlined). Demo
          custody only.
        </p>
      </section>

      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <SectionTitle icon={ShieldCheck}>Protocol 30 features in use</SectionTitle>
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          {[
            {
              title: "CAP-84 — W... muxed contract addresses",
              desc: "Each Orbit Link gets a deterministic shareable W... address (native StrKey.encodeMuxedContract, 40-byte payload). Paying it via deposit_muxed executes the 3-way split atomically in that transaction.",
            },
            {
              title: "CAP-87 — post-quantum guardian",
              desc: "The policy vault verifies genuine NIST FIPS 204 ML-DSA-65 signatures on-chain (env.crypto().ml_dsa_65_verify, context b\"ngPAY-PQ-FREEZE-v1\") for emergency freeze — no sponsor key required.",
            },
            {
              title: "SEP-40 dual-oracle FX guard",
              desc: "Reflector feeds read cross-contract, checked against a secondary attestation. Stale prices and excess deviation trip the breaker: quotes pause instead of guessing. USD/NGN display combines Reflector with live spot FX (Reflector testnet has no NGN feed).",
            },
            {
              title: "SEP-10 / SEP-24 cash ramps",
              desc: "Interactive anchor deposit/withdraw against Stellar's test anchor is live on testnet. African mainnet anchors are adapter-stage targets, not contracted partners.",
            },
          ].map((f) => (
            <div key={f.title} className="rounded-xl bg-[#050908]/70 border border-white/[0.08] p-4 space-y-1.5">
              <div className="font-bold text-[#F3F7F5] text-sm">{f.title}</div>
              <p className="text-xs text-[#9FB3AA] leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="orbit-card rounded-2xl p-6 space-y-4">
        <SectionTitle icon={FileSearch}>Executed-split proof — check the ledger</SectionTitle>
        <p className="text-xs text-[#9FB3AA] leading-relaxed">
          Don&apos;t trust the screenshot. Check the ledger. A receipt claims{" "}
          <span className="font-mono text-[#F3F7F5]">executed_split</span> only
          after a confirmed sweep transaction; anything else is labelled
          allocation-only with the reason.
        </p>
        <div className="divide-y divide-white/[0.08]">
          {PROOF.map((p) => (
            <div key={p.label} className="py-3.5 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-bold text-sm text-[#F3F7F5]">{p.label}</span>
                {p.hash ? (
                  <a
                    href={stellarExpertTxUrl(p.hash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-xs text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                  >
                    {p.hashLabel}
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <span className="font-mono text-xs text-[#F59E0B]">{p.hashLabel}</span>
                )}
              </div>
              <p className="text-xs text-[#9FB3AA] leading-relaxed">{p.detail}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-[#9FB3AA]">
          Run a fresh split yourself:{" "}
          <Link href="/judge" className="text-[#34D399] font-semibold hover:underline">
            the one-click demo
          </Link>{" "}
          pays link 1001 from an ephemeral Friendbot-funded payer and only
          claims success after RPC confirmation.
        </p>
      </section>

      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <SectionTitle icon={Bot}>Agent payments — x402 + MCP (testnet prototype)</SectionTitle>
        <div className="space-y-3 text-sm text-[#9FB3AA] leading-relaxed">
          <p>
            AI agents can pay Orbit Links over HTTP.{" "}
            <span className="font-mono text-[#F3F7F5]">GET /api/x402/pay/[linkId]</span>{" "}
            and <span className="font-mono text-[#F3F7F5]">/api/x402/resource</span>{" "}
            implement the x402 v2 <span className="font-mono">exact</span> scheme
            on <span className="font-mono">stellar:testnet</span>: unpaid
            requests get HTTP 402 with payment requirements settling to the
            router contract (the link&apos;s CAP-84 W... address travels as
            attribution metadata — settling directly to a muxed address fails
            facilitator event validation). Paid retries are verified/settled
            via the Built on Stellar facilitator, then{" "}
            <span className="font-mono text-[#F3F7F5]">sweep_settlement</span>{" "}
            executes the split; failed sweeps persist as recoverable pending
            records keyed by the idempotent settlement reference.
          </p>
          <p>
            <span className="font-mono text-[#F3F7F5]">/api/mcp</span> (HTTP
            JSON-RPC) and <span className="font-mono">npm run mcp</span>{" "}
            (stdio) expose the same orbit-service as MCP tools — FX
            status/quote, link list/get/create, guarded pay, balance, vault
            inspect, budget proposals. HTTP requires{" "}
            <span className="font-mono">Authorization: Bearer &lt;MCP_API_KEY&gt;</span>;
            write tools fail closed when the key is unset.
          </p>
          <ul className="list-disc pl-5 space-y-1 text-xs">
            <li>Guardrails are invariants: testnet-only (mainnet config refused), $5 per-call / $25 daily caps, $1 human-confirmation threshold, recipient allowlists.</li>
            <li>Replay protection: one payment proof = one delivery; reuse is rejected 409. Reserve-before-settlement, confirm/release after.</li>
            <li>Rate limits on <span className="font-mono">/api/mcp</span> and <span className="font-mono">/api/x402/*</span>; sweep-recovery admin endpoint is operator-only and fail-closed.</li>
            <li>The settler is a trusted hot key on testnet — funds can only go to a link&apos;s configured destinations, never to the settler. Mainnet needs a custody redesign (see threat model).</li>
          </ul>
        </div>
      </section>

      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <SectionTitle icon={Code2}>Code &amp; docs</SectionTitle>
        <div className="grid sm:grid-cols-2 gap-2">
          {DOCS.map((d) => (
            <a
              key={d.href}
              href={d.href}
              target="_blank"
              rel="noreferrer"
              className="min-h-[44px] flex items-center justify-between gap-2 rounded-xl bg-[#050908] border border-white/[0.08] px-4 py-2.5 text-sm font-semibold text-[#F3F7F5] hover:border-[#10B981]/40 transition"
            >
              {d.label}
              <ExternalLink className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            </a>
          ))}
        </div>
        <p className="text-xs text-[#9FB3AA] leading-relaxed">
          Local checks: <span className="font-mono text-[#F3F7F5]">cargo test</span> ·{" "}
          <span className="font-mono text-[#F3F7F5]">npx tsc --noEmit</span> ·{" "}
          <span className="font-mono text-[#F3F7F5]">npm run test:agent</span> ·{" "}
          <span className="font-mono text-[#F3F7F5]">npm run test:smoke</span>.
          Questions or bugs:{" "}
          <a
            href="https://github.com/igboze/ngPAY/issues"
            target="_blank"
            rel="noreferrer"
            className="text-[#34D399] font-semibold hover:underline"
          >
            GitHub issues
          </a>
          .
        </p>
      </section>
    </div>
  );
}
