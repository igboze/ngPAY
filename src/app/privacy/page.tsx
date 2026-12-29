import { TrustPage, OWNER_PLACEHOLDER } from "@/components/TrustPage";

export default function PrivacyPage() {
  return (
    <TrustPage
      eyebrow="Privacy"
      title="Your data, plainly."
      intro="ngPAY Orbit is built so core financial state lives on the Stellar network, not in our database."
      sections={[
        {
          heading: "What is public by design",
          body: [
            "Stellar is a public ledger: wallet addresses, payment links, amounts, and splits recorded on-chain are visible to anyone. Never put private information (full names, phone numbers) in a payment-link title.",
          ],
        },
        {
          heading: "What we store",
          body: [
            "There is no ngPAY Orbit account database for core flows. Your demo Testnet wallet key, if you create one, is stored in your own browser. Telegram interactions are processed to answer your commands; message content is not sold.",
            `Analytics / cookies in use: ${OWNER_PLACEHOLDER}`,
            `Data retention and deletion contact: ${OWNER_PLACEHOLDER}`,
          ],
        },
      ]}
    />
  );
}
