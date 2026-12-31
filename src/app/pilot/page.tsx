"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Info,
  Loader2,
  Split,
  TriangleAlert,
} from "lucide-react";
import { SplitBar } from "@/components/SplitBar";

interface PilotStatus {
  configured: boolean | null;
  note?: string;
}

interface SubmitState {
  kind: "idle" | "sending" | "done" | "error";
  message?: string;
  nextStep?: string;
  fieldErrors?: Record<string, string>;
}

const inputClass =
  "w-full min-h-[46px] rounded-xl bg-[#050908]/80 border border-white/[0.12] px-3.5 py-2.5 text-sm text-[#F3F7F5] placeholder:text-[#B9CCC2] focus:outline-none focus:border-[#10B981]/60";
const labelClass = "block text-sm font-semibold text-[#F3F7F5] mb-1.5";

export default function PilotPage() {
  const [status, setStatus] = useState<PilotStatus>({ configured: null });
  const [submit, setSubmit] = useState<SubmitState>({ kind: "idle" });
  const [form, setForm] = useState({
    name: "",
    email: "",
    country: "",
    primaryWork: "development",
    paidTodayVia: "bank_transfer",
    monthlyIncomeBand: "",
    note: "",
    consent: false,
    website: "",
  });

  useEffect(() => {
    fetch("/api/pilot")
      .then((r) => r.json())
      .then((d) => setStatus({ configured: Boolean(d.configured), note: d.note }))
      .catch(() => setStatus({ configured: null }));
  }, []);

  const set = (key: keyof typeof form, value: string | boolean) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmit({ kind: "sending" });
    try {
      const res = await fetch("/api/pilot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          monthlyIncomeBand: form.monthlyIncomeBand || undefined,
          note: form.note || undefined,
        }),
      });
      const data = await res.json();
      if (data.ok && data.stored) {
        setSubmit({ kind: "done", message: data.message });
      } else {
        setSubmit({
          kind: "error",
          message: data.error || "We couldn't save your signup just now.",
          nextStep: data.nextStep,
          fieldErrors: data.fieldErrors,
        });
        if (data.code === "PILOT_NOT_CONFIGURED") {
          setStatus({ configured: false });
        }
      }
    } catch {
      setSubmit({
        kind: "error",
        message: "The signup request didn't complete — the network dropped it.",
        nextStep: "Nothing was stored. Check your connection and try again.",
      });
    }
  }

  const fieldError = (key: string) =>
    submit.fieldErrors?.[key] ? (
      <p id={`pilot-${key}-error`} className="text-xs text-[#F87171] mt-1">
        {submit.fieldErrors[key]}
      </p>
    ) : null;
  const describedBy = (key: string) =>
    submit.fieldErrors?.[key] ? `pilot-${key}-error` : undefined;

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-3xl glass-panel p-5 sm:p-10">
        <div className="relative grid lg:grid-cols-12 gap-8">
          <div className="lg:col-span-6 space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mono-label text-[#34D399]">For freelancers &amp; remote workers</span>
              <span className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B] font-mono text-[11px] tracking-[0.08em]">
                FREE TO JOIN · STARTS WITH DEMO MONEY
              </span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[#F3F7F5]">
              You did the work.{" "}
              <span className="text-[#10B981]">Getting paid shouldn&apos;t be the hard part.</span>
            </h1>
            <p className="text-[#9FB3AA] text-sm sm:text-lg leading-relaxed">
              If clients abroad pay you, you know the routine: money lands
              days late, fees nibble at it, then you manually move it around
              — some to spend, some to save, some for bills. We&apos;re
              building ngPAY Orbit so one payment link does that sorting for
              you: every payment arrives already split across wallet,
              savings, and spend. Join the pilot and help us build the
              version that actually fits how you get paid.
            </p>
            <div className="orbit-card rounded-2xl p-5 space-y-3">
              <div className="mono-label text-[#34D399]">
                Imagine every payment arriving like this — you choose the split
              </div>
              <SplitBar walletPct={60} yieldPct={25} spendPct={15} />
              <p className="text-xs text-[#9FB3AA] flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" />
                <span>
                  The savings part goes to a savings wallet you choose. We
                  don&apos;t promise interest today — if that ever changes,
                  we&apos;ll show exactly where it comes from.
                </span>
              </p>
            </div>
            <ul className="space-y-2.5 text-sm text-[#9FB3AA]">
              {[
                "What you get: early access in small groups, a direct line to tell us what hurts about getting paid today, and first word when real-money cash-out opens.",
                "What you'll do: try the demo with free play money, get paid through a test link, and tell us honestly what confused or delighted you. No crypto knowledge needed.",
                "What it costs: nothing. No card, no wallet to set up, no real money at risk while we're in demo.",
                "The honest bit: you can't cash out real money through ngPAY Orbit yet. Joining the pilot is how you hear the moment that changes.",
                "Use it where you already are: the web app and Telegram both work, with the same features.",
              ].map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <div className="rounded-2xl bg-[#050908]/70 border border-white/[0.08] p-4 space-y-2">
              <div className="font-bold text-[#F3F7F5] text-sm">What happens after you join</div>
              <ol className="list-decimal pl-5 space-y-1.5 text-sm text-[#9FB3AA] leading-relaxed">
                <li>You join the list — two minutes, nothing charged, no wallet needed.</li>
                <li>We email you before your group opens. Groups open in waves; we&apos;d rather email you a real date than guess one today.</li>
                <li>You practise with free demo money: create a link, get &ldquo;paid&rdquo;, watch it split itself.</li>
                <li>Real payments and cash-out begin only when that service is live — we&apos;ll tell you plainly by email first.</li>
              </ol>
            </div>
            <Link
              href="/judge"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#34D399] hover:underline min-h-[44px]"
            >
              <Split className="w-4 h-4" /> See it work first (10-second demo)
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="lg:col-span-6">
            <div className="glass-panel rounded-3xl p-5 sm:p-7 space-y-5">
              <div>
                <h2 className="text-xl font-extrabold text-[#F3F7F5]">
                  Count me in
                </h2>
                <p className="text-sm text-[#9FB3AA] mt-1">
                  Tell us a little about how you get paid today. We open
                  small groups in waves and email you before yours starts.
                </p>
              </div>

              {status.configured === false && (
                <div role="status" className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 p-4 flex items-start gap-2.5">
                  <TriangleAlert className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
                  <p className="text-sm text-[#F3F7F5]">
                    Signups aren&apos;t open on this version yet, so we
                    can&apos;t save your details right now. We&apos;d rather
                    tell you plainly than lose your signup — please check
                    back soon, or reach us via the support page.
                  </p>
                </div>
              )}

              {submit.kind === "done" ? (
                <div
                  aria-live="polite"
                  className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/40 p-5 space-y-3"
                >
                  <CheckCircle2 className="w-6 h-6 text-[#10B981]" />
                  <p className="text-sm text-[#F3F7F5]">{submit.message}</p>
                  <p className="text-sm text-[#9FB3AA] leading-relaxed">
                    <strong className="text-[#F3F7F5]">Next step:</strong>{" "}
                    watch{" "}
                    <span className="font-mono text-[#F3F7F5]">{form.email}</span>{" "}
                    — we email that address before your cohort opens. Cohorts
                    open in waves, so there is no date to count down to yet.
                  </p>
                  <p className="text-sm text-[#9FB3AA] leading-relaxed">
                    Wrong email? Submit the form again with the correct
                    address so we email the right inbox.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSubmit({ kind: "idle" });
                        set("email", "");
                      }}
                      className="min-h-[44px] inline-flex items-center px-4 py-2.5 rounded-xl border border-white/[0.16] text-sm font-semibold text-[#F3F7F5] cursor-pointer"
                    >
                      Use a different email
                    </button>
                    <Link
                      href="/judge"
                      className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-semibold text-[#34D399] hover:underline"
                    >
                      See it work (demo) <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              ) : (
                <form onSubmit={onSubmit} className="space-y-4" noValidate>
                  <div>
                    <label htmlFor="pilot-name" className={labelClass}>
                      Your name
                    </label>
                    <input
                      id="pilot-name"
                      className={inputClass}
                      value={form.name}
                      onChange={(e) => set("name", e.target.value)}
                      autoComplete="name"
                      aria-invalid={Boolean(submit.fieldErrors?.name)}
                      aria-describedby={describedBy("name")}
                      required
                    />
                    {fieldError("name")}
                  </div>
                  <div>
                    <label htmlFor="pilot-email" className={labelClass}>
                      Email
                    </label>
                    <input
                      id="pilot-email"
                      type="email"
                      className={inputClass}
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                      autoComplete="email"
                      aria-invalid={Boolean(submit.fieldErrors?.email)}
                      aria-describedby={describedBy("email")}
                      required
                    />
                    {fieldError("email")}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="pilot-country" className={labelClass}>
                        Country you live in
                      </label>
                      <input
                        id="pilot-country"
                        className={inputClass}
                        value={form.country}
                        onChange={(e) => set("country", e.target.value)}
                        autoComplete="country-name"
                        placeholder="Nigeria"
                        aria-invalid={Boolean(submit.fieldErrors?.country)}
                        aria-describedby={describedBy("country")}
                        required
                      />
                      {fieldError("country")}
                    </div>
                    <div>
                      <label htmlFor="pilot-work" className={labelClass}>
                        Your main work
                      </label>
                      <select
                        id="pilot-work"
                        className={inputClass}
                        value={form.primaryWork}
                        onChange={(e) => set("primaryWork", e.target.value)}
                      >
                        <option value="design">Design</option>
                        <option value="development">Development</option>
                        <option value="writing">Writing</option>
                        <option value="marketing">Marketing</option>
                        <option value="video_media">Video / media</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="pilot-paid" className={labelClass}>
                        How clients pay you today
                      </label>
                      <select
                        id="pilot-paid"
                        className={inputClass}
                        value={form.paidTodayVia}
                        onChange={(e) => set("paidTodayVia", e.target.value)}
                      >
                        <option value="bank_transfer">Bank transfer</option>
                        <option value="paypal_payoneer_wise">
                          PayPal / Payoneer / Wise
                        </option>
                        <option value="crypto">Crypto</option>
                        <option value="employer_platform">
                          Platform (Upwork, Deel, …)
                        </option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="pilot-band" className={labelClass}>
                        Typical monthly income (optional)
                      </label>
                      <select
                        id="pilot-band"
                        className={inputClass}
                        value={form.monthlyIncomeBand}
                        onChange={(e) => set("monthlyIncomeBand", e.target.value)}
                      >
                        <option value="">Prefer not to say</option>
                        <option value="under_500">Under $500</option>
                        <option value="500_2000">$500 – $2,000</option>
                        <option value="2000_5000">$2,000 – $5,000</option>
                        <option value="over_5000">Over $5,000</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="pilot-note" className={labelClass}>
                      What&apos;s the hardest part of getting paid? (optional)
                    </label>
                    <textarea
                      id="pilot-note"
                      className={`${inputClass} min-h-[84px]`}
                      value={form.note}
                      onChange={(e) => set("note", e.target.value)}
                      maxLength={500}
                      aria-invalid={Boolean(submit.fieldErrors?.note)}
                      aria-describedby={describedBy("note")}
                    />
                    {fieldError("note")}
                  </div>

                  {/* Honeypot — hidden from humans, catches naive bots. */}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="pilot-website">Website</label>
                    <input
                      id="pilot-website"
                      tabIndex={-1}
                      autoComplete="off"
                      value={form.website}
                      onChange={(e) => set("website", e.target.value)}
                    />
                  </div>

                  <label className="flex items-start gap-2.5 text-sm text-[#9FB3AA] cursor-pointer">
                    <input
                      type="checkbox"
                      aria-invalid={Boolean(submit.fieldErrors?.consent)}
                      aria-describedby={describedBy("consent")}
                      className="mt-0.5 w-5 h-5 shrink-0 accent-[#10B981]"
                      checked={form.consent}
                      onChange={(e) => set("consent", e.target.checked)}
                    />
                    <span>
                      Email me about the ngPAY Orbit freelancer pilot. My
                      details are used only for the pilot — no payment data,
                      no keys, no spam list resale.
                    </span>
                  </label>
                  {fieldError("consent")}

                  {submit.kind === "error" && (
                    <div aria-live="polite" className="rounded-2xl bg-[#F87171]/10 border border-[#F87171]/40 p-4 flex items-start gap-2.5">
                      <TriangleAlert className="w-5 h-5 text-[#F87171] shrink-0 mt-0.5" />
                      <div className="text-sm text-[#F3F7F5] space-y-1">
                        <p>{submit.message}</p>
                        {submit.nextStep && (
                          <p className="text-[#9FB3AA]">{submit.nextStep}</p>
                        )}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submit.kind === "sending" || status.configured === false}
                    className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-50 text-[#050908] font-bold text-base transition cursor-pointer"
                  >
                    {submit.kind === "sending" ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" /> Saving…
                      </>
                    ) : status.configured === false ? (
                      "Signups not open yet — check back soon"
                    ) : (
                      "Count me in"
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
