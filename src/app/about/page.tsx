import { TrustPage, OWNER_PLACEHOLDER } from "@/components/TrustPage";

export default function AboutPage() {
  return (
    <TrustPage
      eyebrow="About ngPAY Orbit"
      title="Money that routes itself."
      intro="ngPAY Orbit is Africa-to-global programmable money, built on Stellar. One payment link splits every payment you receive into wallet (spendable), savings, and spend allowance — automatically, the moment it arrives. It works with full parity on the Web App and Telegram (Bot + Mini App)."
      sections={[
        {
          heading: "What is live today",
          body: [
            "The three ngPAY Orbit contracts (payment-link router, FX rate guard, and budget vault) are live on Stellar Testnet. Testnet is a public test network: balances there are test money with no real-world value, and no real funds move.",
            "Mainnet cash-in/cash-out anchors, Circle CCTP mainnet execution, and NEAR Intents mainnet swaps are adapter-stage — built and previewable, not yet usable with real money. We label them that way everywhere.",
          ],
        },
        {
          heading: "Who holds the money?",
          body: [
            "With your own Stellar wallet connected, you hold your keys and approve every transaction yourself — ngPAY Orbit cannot move your funds. The free Testnet demo wallet is for trying the product with test money only; never send real funds to a demo wallet address.",
            "Because the contracts live on the Stellar network, your links and budgets keep existing on-chain even if this website is unavailable. Don't trust the screenshot. Check the ledger.",
          ],
        },
        {
          heading: "Who runs ngPAY Orbit?",
          body: [
            `Legal entity: ${OWNER_PLACEHOLDER}`,
            `Licensing / regulatory status: ${OWNER_PLACEHOLDER}`,
            `Registered address: ${OWNER_PLACEHOLDER}`,
          ],
        },
      ]}
    />
  );
}
