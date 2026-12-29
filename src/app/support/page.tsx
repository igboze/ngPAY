import { TrustPage, OWNER_PLACEHOLDER } from "@/components/TrustPage";

export default function SupportPage() {
  return (
    <TrustPage
      eyebrow="Support"
      title="Get help."
      intro="Something looks wrong? Start here — and remember the golden rule: ngPAY Orbit will never ask for your seed phrase or private key. Anyone who does is trying to steal from you."
      sections={[
        {
          heading: "Common problems",
          body: [
            "Payment link not found: check the link for typos and confirm it with the sender. Real links look like /pay/1001.",
            "Wallet won't connect: make sure your Stellar wallet is set to Testnet for this demo, then reconnect.",
            "Amount looks wrong: amounts show fiat estimates (≈ $ / ₦) next to XLM. Rates move; the XLM amount is what settles on Testnet.",
          ],
        },
        {
          heading: "Contact us",
          body: [
            `Support email: ${OWNER_PLACEHOLDER}`,
            `Support Telegram / community channel: ${OWNER_PLACEHOLDER}`,
            `Official Telegram bot handle (verify before trusting any bot): ${OWNER_PLACEHOLDER}`,
            "When reporting a payment issue, include the transaction hash or payment-link number — never your seed phrase.",
          ],
        },
      ]}
    />
  );
}
