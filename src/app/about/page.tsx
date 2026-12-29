import Link from "next/link";
import { ShieldCheck, AlertTriangle, ExternalLink, Lock, Landmark } from "lucide-react";
import { STELLAR_CONFIG, stellarExpertContractUrl } from "@/lib/stellar-config";

export default function AboutPage() {
  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="space-y-2">
        <div className="mono-label text-[#34D399]">About ngPAY Orbit</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Who holds your money — and how ngPAY Orbit works.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] leading-relaxed">
          ngPAY Orbit is an Africa-to-global payment link and budget platform
          built on Stellar, accessible with full parity on Web, Mobile App, and
          Telegram.
        </p>
      </div>

      {/* Custody Explainer */}
      <section className="orbit-card rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#F3F7F5] flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#10B981]" />
          Who holds the money?
        </h2>
        <div className="space-y-3 text-sm text-[#9FB3AA] leading-relaxed">
          <p>
            <strong className="text-[#F3F7F5]">
              When you use your own Stellar wallet (Freighter, LOBSTR, xBull,
              Albedo, Rabet, or Hana):
            </strong>{" "}
            You keep custody of your keys. Every payment you receive through an
            Orbit Link splits atomically on the Stellar blockchain directly to
            the destination addresses you chose — ngPAY Orbit never takes
            custody of your funds or holds your recovery phrase.
          </p>
          <p>
            <strong className="text-[#F3F7F5]">
              When you use the Testnet Demo Wallet (browser) or the Telegram Bot
              Testnet Wallet:
            </strong>{" "}
            These are <strong className="text-[#F59E0B]">Stellar Testnet demo wallets only</strong>{" "}
            for testing with free play tokens. The browser demo wallet key is
            stored in your browser&apos;s local storage; the Telegram Bot Testnet
            wallet is deterministically derived server-side so you can test
            without installing a wallet.{" "}
            <strong className="text-[#F3F7F5]">
              Never send real mainnet assets to a Testnet demo wallet.
            </strong>
          </p>
          <p>
            <strong className="text-[#F3F7F5]">
              What happens if the ngPAY Orbit website disappears?
            </strong>{" "}
            Your wallet funds and any Orbit Vault budget balances live directly
            on the public Stellar ledger, not in a private ngPAY database.
            Anyone with your Stellar wallet recovery phrase can still access
            their balances and interact directly with the public Soroban smart
            contracts on Stellar.
          </p>
        </div>
      </section>

      {/* Licensing & Owner Decisions */}
      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#F3F7F5] flex items-center gap-2">
          <Landmark className="w-5 h-5 text-[#F59E0B]" />
          Operating Status &amp; Licensing (Honest Disclosure)
        </h2>
        <div className="space-y-3 text-sm text-[#9FB3AA] leading-relaxed">
          <p>
            <strong className="text-[#F3F7F5]">Current environment:</strong>{" "}
            ngPAY Orbit is currently operating as a{" "}
            <strong className="text-[#F59E0B]">
              Stellar Testnet prototype — no real money is accepted, transmitted,
              or custodied
            </strong>
            . Mainnet fiat cash-in/cash-out partners (such as LinkIO, Yellow
            Card, and MoneyGram) and cross-chain bridges are adapter-stage
            previews only.
          </p>
          <div className="rounded-xl bg-[#050908] border border-[#F59E0B]/35 p-4 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 font-mono font-bold text-[#F59E0B]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              OWNER DECISION REQUIRED BEFORE MAINNET LAUNCH
            </div>
            <ul className="list-disc pl-5 space-y-1 text-[#9FB3AA]">
              <li>
                <strong className="text-[#F3F7F5]">Legal Entity Name:</strong>{" "}
                <span className="font-mono text-[#F59E0B]">
                  [OWNER DECISION: Legal Entity Name]
                </span>
              </li>
              <li>
                <strong className="text-[#F3F7F5]">Licensing &amp; Regulatory Wording:</strong>{" "}
                <span className="font-mono text-[#F59E0B]">
                  [OWNER DECISION: Applicable CBN / IMTO / VASP / partner licensing disclosure]
                </span>
              </li>
              <li>
                <strong className="text-[#F3F7F5]">Mainnet Bot Wallet Custody Model:</strong>{" "}
                <span className="font-mono text-[#F59E0B]">
                  [OWNER DECISION: Non-custodial Mini App signing vs licensed custodial partner]
                </span>
              </li>
              <li>
                <strong className="text-[#F3F7F5]">Production Custom Domain:</strong>{" "}
                <span className="font-mono text-[#F59E0B]">
                  [OWNER DECISION: Production Domain]
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Public On-Chain Contracts */}
      <section className="glass-panel rounded-2xl p-6 space-y-3">
        <h2 className="text-base font-bold text-[#F3F7F5] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#34D399]" />
          Public Stellar Testnet Smart Contracts
        </h2>
        <div className="grid sm:grid-cols-3 gap-3 text-xs font-mono">
          {[
            { name: "Payment Splitter", id: STELLAR_CONFIG.contracts.router },
            { name: "FX Guard", id: STELLAR_CONFIG.contracts.oracleGuard },
            { name: "Budget Vault", id: STELLAR_CONFIG.contracts.policyVault },
          ].map((c) => (
            <a
              key={c.name}
              href={stellarExpertContractUrl(c.id)}
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-[#050908] border border-white/[0.08] p-3 hover:border-[#10B981]/40 transition space-y-1"
            >
              <div className="text-[#9FB3AA]">{c.name}</div>
              <div className="text-[#38BDF8] break-all inline-flex items-center gap-1">
                {c.id.slice(0, 10)}…{c.id.slice(-6)}
                <ExternalLink className="w-3 h-3 shrink-0" />
              </div>
            </a>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-3 text-xs">
        <Link href="/fees" className="text-[#34D399] hover:underline font-semibold">
          Read Fees →
        </Link>
        <Link href="/support" className="text-[#34D399] hover:underline font-semibold">
          Contact Support →
        </Link>
      </div>
    </div>
  );
}
