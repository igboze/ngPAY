import Link from "next/link";
import { BrandMark } from "./BrandMark";

/** Shared shell for trust pages. Owner-decision placeholders are marked. */
export function TrustPage({
  eyebrow,
  title,
  intro,
  sections,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  sections: { heading: string; body: string[] }[];
}) {
  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div className="space-y-3">
        <BrandMark className="w-10 h-10" />
        <div className="mono-label text-[#34D399]">{eyebrow}</div>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-[#F3F7F5]">{title}</h1>
        <p className="text-[#9FB3AA] leading-relaxed">{intro}</p>
      </div>
      {sections.map((s) => (
        <section key={s.heading} className="orbit-card rounded-3xl p-6 space-y-3">
          <h2 className="text-lg font-bold text-[#F3F7F5]">{s.heading}</h2>
          {s.body.map((para, i) => (
            <p key={i} className="text-sm text-[#9FB3AA] leading-relaxed">
              {para}
            </p>
          ))}
        </section>
      ))}
      <p className="text-xs text-[#9FB3AA]">
        Questions? See <Link href="/support" className="text-[#34D399] hover:underline">Support</Link>{" "}
        or read <Link href="/fees" className="text-[#34D399] hover:underline">Fees</Link>. ngPAY Orbit
        works with full parity on the Web App and Telegram (Bot + Mini App).
      </p>
    </div>
  );
}

export const OWNER_PLACEHOLDER =
  "[OWNER TO CONFIRM — this detail has not been published yet. Do not rely on it until the ngPAY Orbit team fills it in.]";
