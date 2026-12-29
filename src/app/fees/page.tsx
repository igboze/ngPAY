import { TrustPage } from "@/components/TrustPage";

export default function FeesPage() {
  return (
    <TrustPage
      eyebrow="Fees"
      title="What it costs — plainly."
      intro="No hidden charges. Here is exactly what you pay today, and what may change at mainnet."
      sections={[
        {
          heading: "Today (Stellar Testnet demo)",
          body: [
            "ngPAY Orbit fee: 0%. The demo runs on Stellar Testnet with test money, so there is nothing real to charge.",
            "Stellar network fee: a tiny fraction of a cent in XLM per transaction, paid to the network — on Testnet this is also test money. The free Testnet wallet top-up covers it.",
            "Exchange rates shown are estimates from live price feeds with a safety check (FX Guard). If feeds disagree, we pause rather than guess. Estimates are not guaranteed rates.",
          ],
        },
        {
          heading: "At mainnet (not live yet)",
          body: [
            "Mainnet fees have not been published yet. Before any real-money launch, this page will list the ngPAY Orbit fee, anchor cash-in/cash-out fees, and who pays network fees — and every checkout will show fee and total before you confirm.",
            "Savings/yield: no yield is promised today. The savings slice simply routes to the destination you choose; if a yield product is added, its source, rate, and risk will be stated here and at the point of use.",
          ],
        },
      ]}
    />
  );
}
