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
              <span className="mono-label text-[#34D399]">Freelancer pilot</span>
              <span className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B] font-mono text-[11px] tracking-[0.08em]">
                STARTS ON STELLAR TESTNET
              </span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[#F3F7F5]">
              Get paid once.{" "}
              <span className="text-[#10B981]">Split at receipt.</span>
            </h1>
            <p className="text-[#9FB3AA] text-sm sm:text-lg leading-relaxed">
              If clients abroad pay you, you know the routine: money lands,
              then you manually move it — some to spend, some to save, some
              stays for bills. ngPAY Orbit does that division in the payment
              itself: one link, and every payment arrives already split across
              wallet, savings, and spend.
            </p>
            <div className="orbit-card rounded-2xl p-5 space-y-3">
              <div className="mono-label text-[#34D399]">
                Example split — you choose your own
              </div>
              <SplitBar walletPct={60} yieldPct={25} spendPct={15} />
              <p className="text-xs text-[#9FB3AA] flex items-start gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#34D399] shrink-0 mt-0.5" />
                <span>
                  Savings routes to your chosen savings wallet. No yield rate
                  is promised today — we&apos;ll only ever quote one when a
                  real, disclosed source is live.
                </span>
              </p>
            </div>
            <ul className="space-y-2.5 text-sm text-[#9FB3AA]">
              {[
                "Cohorts open in waves, not all at once. We email you before your cohort opens — we are not promising a start date today, because we would rather email you a real one than a guessed one.",
                "Pilot cohorts start on Stellar Testnet with free test funds — no real money moves until a mainnet corridor is live and we tell you plainly.",
                "Cash-out in plain terms: you cannot cash out real money through ngPAY Orbit yet. The mainnet corridor that would let you do that is not live; joining the pilot is how you hear when it opens.",
                "Same account and rules on the installable web app and Telegram (Bot + Mini App).",
                "We'll ask what actually hurts about getting paid today, and build the corridor around real answers — not assumptions.",
              ].map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <div className="rounded-2xl bg-[#050908]/70 border border-white/[0.08] p-4 space-y-2">
              <div className="font-bold text-[#F3F7F5] text-sm">What happens next</div>
              <ol className="list-decimal pl-5 space-y-1.5 text-sm text-[#9FB3AA] leading-relaxed">
                <li>You join the list — nothing is charged and no wallet is needed.</li>
                <li>We email you before your cohort opens. Cohorts open in waves; there is no fixed date we can honestly promise today.</li>
                <li>Your cohort starts on Stellar Testnet with free test funds, so you can try real splits with no real money at risk.</li>
                <li>Real-money payments and cash-out only begin when a mainnet corridor is live — we will say so plainly by email before that happens.</li>
              </ol>
            </div>
            <Link
              href="/judge"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#34D399] hover:underline min-h-[44px]"
            >
              <Split className="w-4 h-4" /> See a real split (demo) first
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="lg:col-span-6">
            <div className="glass-panel rounded-3xl p-5 sm:p-7 space-y-5">
              <div>
                <h2 className="text-xl font-extrabold text-[#F3F7F5]">
                  Join the pilot list
                </h2>
                <p className="text-sm text-[#9FB3AA] mt-1">
                  Tell us how you get paid today. Cohorts open in waves and
                  we&apos;ll email you before yours opens — no start date is
                  promised today.
                </p>
              </div>

              {status.configured === false && (
                <div role="status" className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 p-4 flex items-start gap-2.5">
                  <TriangleAlert className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
                  <p className="text-sm text-[#F3F7F5]">
                    Signup storage isn&apos;t configured on this deployment
                    yet, so the form can&apos;t save your details right now.
                    We&apos;d rather say that plainly than lose your signup —
                    please check back once the operator binds storage.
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
                      See a real split (demo) <ArrowRight className="w-4 h-4" />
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
                      "Signup not open on this deployment yet"
                    ) : (
                      "Join the pilot list"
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
