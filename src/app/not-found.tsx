import Link from "next/link";
import { ArrowRight, Compass, Link2 } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";

export default function NotFound() {
  return (
    <div className="max-w-lg mx-auto py-12 sm:py-16">
      <div className="orbit-card rounded-3xl p-7 sm:p-9 text-center space-y-5">
        <div className="flex justify-center">
          <div className="w-14 h-14 rounded-2xl bg-[#050908] border border-white/[0.1] flex items-center justify-center">
            <BrandMark className="w-9 h-9" />
          </div>
        </div>

        <div className="space-y-2">
          <div className="mono-label text-[#F59E0B]">404 · Page Not Found</div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F3F7F5]">
            We couldn&apos;t find that page.
          </h1>
          <p className="text-sm text-[#9FB3AA] leading-relaxed">
            The page or payment link you opened may have moved or been typed
            incorrectly. No funds were affected.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            href="/"
            className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-sm transition"
          >
            <Compass className="w-4 h-4" />
            Go to ngPAY Orbit
          </Link>
          <Link
            href="/links"
            className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#050908] hover:bg-white/[0.06] border border-white/[0.12] text-[#F3F7F5] font-semibold text-sm transition"
          >
            <Link2 className="w-4 h-4 text-[#34D399]" />
            Payment Links
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
