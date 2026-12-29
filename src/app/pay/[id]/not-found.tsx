import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";

/** Invoice-specific not-found for /pay/[id] (distinct from the generic 404). */
export default function PayLinkNotFound() {
  return (
    <div className="max-w-xl mx-auto text-center space-y-5 py-16">
      <BrandMark className="w-14 h-14 mx-auto" />
      <div className="mono-label text-[#F59E0B]">Payment link not found</div>
      <h1 className="text-3xl font-extrabold text-[#F3F7F5]">
        This invoice link doesn&apos;t exist.
      </h1>
      <p className="text-sm text-[#9FB3AA]">
        We couldn&apos;t find that Orbit Link on Stellar Testnet. Check the
        link for typos, or contact the person who sent it and ask them to
        resend it. No money has moved.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link
          href="/"
          className="px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-extrabold text-sm transition"
        >
          Go to ngPAY Orbit
        </Link>
        <Link
          href="/links"
          className="px-5 py-3 rounded-xl bg-[#0B1210] border border-white/[0.12] text-[#F3F7F5] font-semibold text-sm"
        >
          Create a payment link
        </Link>
      </div>
    </div>
  );
}
