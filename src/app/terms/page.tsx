import { TrustPage, OWNER_PLACEHOLDER } from "@/components/TrustPage";

export default function TermsPage() {
  return (
    <TrustPage
      eyebrow="Terms"
      title="Terms of use."
      intro="These terms cover the current Stellar Testnet demo. Full mainnet terms will replace them before any real-money launch."
      sections={[
        {
          heading: "Testnet demo",
          body: [
            "ngPAY Orbit currently operates on Stellar Testnet. Testnet balances have no real-world value, can be reset by the network, and must never be treated as real money. Do not send real funds to any address shown in this demo.",
            "Features labelled mainnet adapter are previews only and are not available for real transactions.",
          ],
        },
        {
          heading: "Your wallet, your responsibility",
          body: [
            "If you connect your own Stellar wallet, you are responsible for your keys and for checking recipient addresses and amounts before approving. Blockchain transactions cannot be reversed.",
            "The free demo wallet stores its Testnet key in your browser for convenience. It is for test money only.",
          ],
        },
        {
          heading: "Operator details",
          body: [
            `Service operator: ${OWNER_PLACEHOLDER}`,
            `Governing law / jurisdiction: ${OWNER_PLACEHOLDER}`,
            `Full mainnet terms: ${OWNER_PLACEHOLDER}`,
          ],
        },
      ]}
    />
  );
}
