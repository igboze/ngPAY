"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Send,
  Smartphone,
  CheckCircle2,
  ExternalLink,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { useTelegram } from "@/components/TelegramProvider";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

interface InlineBtn {
  text: string;
  callback_data?: string;
  url?: string;
  web_app?: { url: string };
}

interface ChatMsg {
  id: string;
  role: "user" | "bot";
  text: string;
  buttons?: InlineBtn[][];
}

const PARITY_MATRIX: Array<{
  feature: string;
  webLabel: string;
  webHref: string | null;
  botLabel: string;
  botCmd: string;
}> = [
  { feature: "Home Menu & Task Picker", webLabel: "Open web home", webHref: "/", botLabel: "/start", botCmd: "/start" },
  { feature: "My Money (Fiat + XLM Balance & My Links)", webLabel: "Open web home", webHref: "/", botLabel: "/wallet", botCmd: "/wallet" },
  { feature: "Create an Auto-Splitting Payment Link", webLabel: "Open /links", webHref: "/links", botLabel: "/newlink", botCmd: "/newlink" },
  { feature: "Confirm & Pay an Invoice (Fiat First)", webLabel: "Open /pay/1001", webHref: "/pay/1001", botLabel: "/pay 1001 $5", botCmd: "/pay 1001 $5" },
  { feature: "Family & Team Weekly Budgets", webLabel: "Open /vault", webHref: "/vault", botLabel: "/budget", botCmd: "/budget" },
  { feature: "Protected USD/NGN Exchange Rates", webLabel: "Open /rails", webHref: "/rails", botLabel: "/rates · /quote 50000", botCmd: "/rates" },
  { feature: "Nigeria NGN On/Off-Ramp (Paj Cash v2)", webLabel: "Open /rails", webHref: "/rails", botLabel: "/ngn · /onramp 20000", botCmd: "/ngn" },
  { feature: "Testnet Cash-In / Cash-Out Partner", webLabel: "Open /rails", webHref: "/rails", botLabel: "/cashout", botCmd: "/cashout" },
  { feature: "Ledger Proof & Developer Tools", webLabel: "Advanced sections in the web app", webHref: null, botLabel: "/advanced", botCmd: "/advanced" },
];

/**
 * Cleanly renders Telegram-style *bold*, _italic_, and `code` spans inside the web
 * simulator so users never see ugly raw markdown asterisks or backticks.
 */
function renderBotFormattedText(text: string): React.ReactNode {
  return text.split("\n").map((line, lineIdx) => {
    const tokens = line.split(/(\*[^*]+\*|`[^`]+`|_[^_]+_)/g);
    return (
      <div key={lineIdx} className={line === "" ? "h-2" : ""}>
        {tokens.map((tok, i) => {
          if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
            return (
              <strong key={i} className="font-bold text-[#F3F7F5]">
                {tok.slice(1, -1)}
              </strong>
            );
          }
          if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
            return (
              <code
                key={i}
                className="px-1.5 py-0.5 rounded bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#34D399] break-all"
              >
                {tok.slice(1, -1)}
              </code>
            );
          }
          if (tok.startsWith("_") && tok.endsWith("_") && tok.length > 2) {
            return (
              <em key={i} className="not-italic text-[#F59E0B] font-medium">
                {tok.slice(1, -1)}
              </em>
            );
          }
          return <React.Fragment key={i}>{tok}</React.Fragment>;
        })}
      </div>
    );
  });
}

export default function TelegramBotPage() {
  const { isTelegram, tgUser, openExternalUrl, haptic } = useTelegram();
  const [botStatus, setBotStatus] = useState<{
    configured: boolean;
    botInfo?: { username?: string; first_name?: string } | null;
  } | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "sim-intro",
      role: "bot",
      text: [
        "*Before you start — this simulator has its own demo wallet.*",
        "Demo wallet with play money — we hold the demo keys for you. Never send real money here.",
        "",
        "It is separate from your Telegram bot wallet and your web wallet, so balances and links you create here do not carry over to those. It uses the same Stellar Testnet service and rules, so what you practise here works the same way there.",
        "",
        "Tap *Start simulator* below to create or reopen this simulator wallet and load the home menu.",
      ].join("\n"),
    },
  ]);
  const [started, setStarted] = useState(false);
  const [initialLoading, setInitialLoading] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const hasInteractedRef = useRef(false);

  const getSimSessionId = () => {
    if (typeof window === "undefined") return "web-sim-guest";
    let id = window.localStorage.getItem("ngpay_tg_sim_session");
    if (!id) {
      id = `sim-${crypto.randomUUID()}`;
      window.localStorage.setItem("ngpay_tg_sim_session", id);
    }
    return id;
  };

  const sendCommand = async (cmdText: string, isInitial = false) => {
    const clean = cmdText.trim();
    if (!clean || (busy && !isInitial)) return;
    setStarted(true);
    if (!isInitial) hasInteractedRef.current = true;
    setBusy(true);
    if (!isInitial) {
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-u`, role: "user", text: clean },
      ]);
    }
    setInput("");
    try {
      const res = await fetch("/api/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          simulate: true,
          input: clean,
          sessionId: getSimSessionId(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-b`,
            role: "bot",
            text: data.reply.text,
            buttons: data.reply.buttons,
          },
        ]);
        if (!isInitial) haptic("success");
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-e`,
            role: "bot",
            text:
              "We couldn't reach the Telegram bot right now.\nWait a moment and try again, or tap Open in Telegram above.",
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-e`,
          role: "bot",
          text:
            "We couldn't reach the Telegram bot right now.\nCheck your internet connection and retry.",
        },
      ]);
    } finally {
      setBusy(false);
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    fetch("/api/telegram/setup")
      .then((r) => r.json())
      .then(setBotStatus)
      .catch(() => {});

    // Deliberately no auto-/start: starting provisions the simulator demo
    // wallet, so the user taps Start after reading the explanation above.
  }, []);

  useEffect(() => {
    // Only scroll to bottom after user sends a command so initial /start greeting stays fully visible!
    if (hasInteractedRef.current && chatContainerRef.current) {
      chatContainerRef.current.scrollTo({
        top: chatContainerRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [messages]);

  const botUsername =
    botStatus?.botInfo?.username || STELLAR_CONFIG.officialTelegramHandle;

  return (
    <div className="space-y-7">
      {/* Header with ONE Prominent Open in Telegram CTA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="mono-label text-[#34D399]">
            Telegram bot and Mini App — same features as the web app
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
            Use ngPAY Orbit right inside Telegram.
          </h1>
          <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
            Create payment links, review &amp; pay invoices in fiat, check
            balances, and manage family budgets directly in chat or in the
            Telegram Mini App.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openExternalUrl(`https://t.me/${botUsername}`)}
          className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-extrabold text-sm cursor-pointer transition shrink-0"
        >
          <Send className="w-4 h-4" />
          Open @{botUsername} in Telegram
          <ExternalLink className="w-4 h-4" />
        </button>
      </div>

      {/* Pinned Anti-Phishing Trust Banner */}
      <div className="rounded-2xl bg-[#0B1210] border border-[#F59E0B]/35 px-4 py-3 text-sm text-[#F3F7F5] flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
        <div>
          <strong className="text-[#F59E0B]">Official Telegram handle:</strong>{" "}
          <span className="font-mono text-[#34D399]">@{botUsername}</span>. We
          will <strong>never</strong> ask for your recovery phrase or secret
          key.
        </div>
      </div>

      {isTelegram && (
        <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 px-4 py-3 text-sm text-[#34D399] flex items-center gap-2">
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>
            Running inside <strong>Telegram Mini App</strong>
            {tgUser?.first_name ? ` as ${tgUser.first_name}` : ""}.
          </span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Unmistakably Labelled Web Simulator */}
        <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden flex flex-col h-[620px]">
          <div className="px-4 sm:px-5 py-3.5 bg-[#0B1210] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <BrandMark className="w-8 h-8 shrink-0" />
              <div>
                <div className="font-bold text-sm text-[#F3F7F5] flex items-center gap-2">
                  <span>Interactive Web Simulator</span>
                </div>
                <div className="text-sm text-[#9FB3AA]">
                  Same Stellar Testnet service and rules as{" "}
                  <span className="font-mono text-[#34D399]">
                    @{botUsername}
                  </span>
                  , but with its own separate demo wallet
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/12 border border-[#F59E0B]/35 font-mono text-sm text-[#F59E0B] inline-flex items-center gap-1">
              <Terminal className="w-3 h-3" />
              WEB PREVIEW
            </span>
          </div>

          <div
            ref={chatContainerRef}
            role="log"
            aria-live="polite"
            aria-label="Telegram simulator conversation"
            className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#050908]"
          >
            {initialLoading ? (
              <div
                className="space-y-3 animate-pulse"
                aria-label="Loading Telegram bot preview"
              >
                <div className="h-36 w-[88%] rounded-2xl bg-white/[0.06]" />
                <div className="grid grid-cols-2 gap-2 w-[88%]">
                  <div className="h-10 rounded-xl bg-white/[0.06]" />
                  <div className="h-10 rounded-xl bg-white/[0.06]" />
                  <div className="h-10 rounded-xl bg-white/[0.06]" />
                  <div className="h-10 rounded-xl bg-white/[0.06]" />
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      m.role === "user"
                        ? "bg-[#10B981] text-[#050908] font-bold"
                        : "bg-[#0B1210] border border-white/[0.08] text-[#F3F7F5]"
                    }`}
                  >
                    {m.role === "bot" ? renderBotFormattedText(m.text) : m.text}
                  </div>

                  {m.buttons && m.buttons.length > 0 && (
                    <div className="mt-2 space-y-1.5 w-full max-w-[92%]">
                      {m.buttons.map((row, rIdx) => (
                        <div key={rIdx} className="flex gap-1.5">
                          {row.map((btn, bIdx) => {
                            if (btn.callback_data) {
                              return (
                                <button
                                  key={bIdx}
                                  disabled={busy}
                                  onClick={() => sendCommand(btn.callback_data!)}
                                  className="flex-1 min-h-[44px] py-2 px-2.5 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] text-[#F3F7F5] text-sm font-semibold cursor-pointer transition"
                                >
                                  {btn.text}
                                </button>
                              );
                            }
                            const targetUrl = btn.web_app?.url || btn.url || "/";
                            const isInternal =
                              typeof window !== "undefined" &&
                              targetUrl.startsWith(window.location.origin);
                            if (isInternal) {
                              const rel =
                                targetUrl.slice(window.location.origin.length) ||
                                "/";
                              return (
                                <Link
                                  key={bIdx}
                                  href={rel}
                                  className="flex-1 min-h-[44px] py-2 px-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] text-sm font-bold flex items-center justify-center text-center"
                                >
                                  {btn.text}
                                </Link>
                              );
                            }
                            return (
                              <button
                                key={bIdx}
                                type="button"
                                onClick={() => openExternalUrl(targetUrl)}
                                className="flex-1 min-h-[44px] py-2 px-2.5 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.1] text-[#38BDF8] text-sm font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                              >
                                {btn.text}
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
            {!started && (
              <button
                type="button"
                disabled={busy}
                onClick={() => sendCommand("/start", true)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer transition"
              >
                Start simulator
              </button>
            )}
            {busy && !initialLoading && (
              <div className="text-sm font-mono text-[#34D399]">
                Updating from Stellar Testnet...
              </div>
            )}
          </div>

          <div className="p-3 border-t border-white/[0.08] bg-[#0B1210] space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Home", cmd: "/start" },
                { label: "My money", cmd: "/wallet" },
                { label: "Create link", cmd: "/newlink" },
                { label: "Pay #1001 ($5)", cmd: "/pay 1001 $5" },
                { label: "Help", cmd: "/help" },
                { label: "Advanced", cmd: "/advanced" },
              ].map((item) => (
                <button
                  key={item.cmd}
                  disabled={busy}
                  onClick={() => sendCommand(item.cmd)}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-[#050908] hover:bg-white/[0.06] border border-white/[0.08] text-sm text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendCommand(input);
              }}
              className="flex gap-2"
            >
              <label htmlFor="telegram-simulator-input" className="sr-only">
                Message the Telegram simulator
              </label>
              <input
                id="telegram-simulator-input"
                aria-label="Message the Telegram simulator"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Type /pay 1001 $5, /quote 50000, or /help..."
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#050908] border border-white/[0.12] text-sm font-mono text-[#F3F7F5] outline-none focus:border-[#10B981]"
              />
              <button
                disabled={busy}
                type="submit"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        </div>

        {/* Right: Web <-> Telegram feature parity, each row clickable */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
              Same Product on Web, Mobile &amp; Telegram
            </h2>
            <p className="text-sm text-[#9FB3AA] leading-relaxed">
              The web app, the live Telegram bot (
              <span className="font-mono text-[#F3F7F5]">@{botUsername}</span>
              ), and this simulator offer the same features and use the same
              Stellar Testnet service and rules. They do{" "}
              <strong className="text-[#F3F7F5]">not</strong> share a wallet:
              each has its own demo wallet, so a balance or link created in
              one does not appear in the others. Exchange rates and payment
              rules are the same everywhere.
            </p>
            <div className="divide-y divide-white/[0.06] text-sm">
              {PARITY_MATRIX.map((row) => (
                <div key={row.feature} className="py-3 space-y-2">
                  <div className="text-[#F3F7F5] font-medium">{row.feature}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {row.webHref ? (
                      <Link
                        href={row.webHref}
                        className="min-h-[44px] inline-flex items-center px-3 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] text-sm font-semibold text-[#F3F7F5]"
                      >
                        {row.webLabel}
                      </Link>
                    ) : (
                      <span className="min-h-[44px] inline-flex items-center px-3 py-2 text-sm text-[#9FB3AA]">
                        {row.webLabel}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => sendCommand(row.botCmd)}
                      aria-label={`Run ${row.botCmd} in the simulator`}
                      className="min-h-[44px] inline-flex items-center px-3 py-2 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-[#10B981]/40 font-mono text-sm text-[#34D399] cursor-pointer disabled:opacity-45"
                    >
                      Run {row.botLabel} in simulator
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
