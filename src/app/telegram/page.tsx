"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Send,
  Smartphone,
  CheckCircle2,
  ExternalLink,
  Terminal,
  Sparkles,
  AlertCircle,
} from "lucide-react";
import { useTelegram } from "@/components/TelegramProvider";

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

const PARITY_MATRIX = [
  { feature: "Protocol 30 Telemetry & Overview", web: "/", bot: "/start" },
  { feature: "Testnet Wallet + Friendbot Funding", web: "Header Wallet", bot: "/wallet · /fund" },
  { feature: "Dual-Oracle Reflector FX + NGN Quote", web: "/rails", bot: "/oracles · /quote 50000" },
  { feature: "CAP-84 W... Links + Checkout + Codec", web: "/links · /pay/1001", bot: "/links · /link 1001 · /muxed" },
  { feature: "Live CAP-84 W... Atomic 3-Way Split", web: "/links · /pay/[id]", bot: "/split 25 · /pay 1001 15" },
  { feature: "Delegated Policy Vault Inspector", web: "/vault", bot: "/vault" },
  { feature: "Real FIPS 204 CAP-87 ML-DSA-65 Freeze", web: "/vault", bot: "/pqfreeze" },
  { feature: "Live SEP-10 + SEP-24 Interactive Ramp", web: "/rails", bot: "/sep24 · /deposit SRT" },
  { feature: "Circle CCTP v2 + NEAR Intents Quote", web: "/rails", bot: "/bridge 25 · /cctp" },
];

export default function TelegramBotPage() {
  const { isTelegram, tgUser, openExternalUrl, haptic } = useTelegram();
  const [botStatus, setBotStatus] = useState<{
    configured: boolean;
    botInfo?: { username?: string; first_name?: string } | null;
  } | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [setupMsg, setSetupMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const sendCommand = async (cmdText: string) => {
    const clean = cmdText.trim();
    if (!clean || busy) return;
    setBusy(true);
    setMessages((prev) => [
      ...prev,
      { id: `${Date.now()}-u`, role: "user", text: clean },
    ]);
    setInput("");
    try {
      const res = await fetch("/api/telegram/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ simulate: true, input: clean }),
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
        haptic("success");
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-e`,
            role: "bot",
            text: `⚠️ ${data?.error || "Bot command failed"}`,
          },
        ]);
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    fetch("/api/telegram/setup")
      .then((r) => r.json())
      .then(setBotStatus)
      .catch(() => {});

    // Boot simulator with live /start response from the real webhook engine
    sendCommand("/start");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleRegisterWebhook = async () => {
    setSetupMsg(null);
    const res = await fetch("/api/telegram/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appUrl: window.location.origin }),
    });
    const d = await res.json();
    if (res.ok && d.ok) {
      setSetupMsg(`Webhook, 12 commands, and Mini App button registered at ${d.webhookUrl}`);
    } else {
      setSetupMsg(d.error || JSON.stringify(d));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <Send className="w-7 h-7 text-sky-400" />
            Telegram Bot + Mini App (100% Web Parity)
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Every feature in ngPAY Orbit runs identically on Web, inside the{" "}
            <strong>Telegram Mini App</strong>, and directly in Telegram chat via{" "}
            <code>/api/telegram/webhook</code> backed by the same{" "}
            <code>orbit-service.ts</code> engine.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-mono border ${
              botStatus?.configured
                ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300"
                : "bg-sky-500/15 border-sky-400/35 text-sky-200"
            }`}
          >
            {botStatus?.configured
              ? `Live Bot: @${botStatus.botInfo?.username || "configured"}`
              : "Live Webhook Simulator Ready"}
          </span>
        </div>
      </div>

      {isTelegram && (
        <div className="rounded-2xl bg-sky-500/15 border border-sky-400/35 px-4 py-3 text-xs text-sky-200 flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-sky-400 shrink-0" />
          <span>
            Running natively inside <strong>Telegram Mini App</strong>
            {tgUser?.first_name ? ` as ${tgUser.first_name}` : ""} — native
            BackButton, HapticFeedback, and Testnet Signer active!
          </span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Live Interactive Telegram Bot Simulator (hits real POST /api/telegram/webhook!) */}
        <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden flex flex-col h-[620px]">
          <div className="px-5 py-3.5 bg-sky-950/50 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300 font-bold text-xs">
                ngP
              </div>
              <div>
                <div className="font-bold text-sm text-white">
                  ngPAY Orbit Bot
                </div>
                <div className="text-[10px] text-emerald-300 font-mono">
                  Connected live to POST /api/telegram/webhook → Stellar Testnet
                </div>
              </div>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
              LIVE RPC
            </span>
          </div>

          {/* Chat messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#070d0c]">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${
                  m.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-xs whitespace-pre-wrap leading-relaxed ${
                    m.role === "user"
                      ? "bg-emerald-500 text-black font-semibold"
                      : "bg-white/[0.06] border border-white/10 text-zinc-100"
                  }`}
                >
                  {m.text}
                </div>

                {m.buttons && m.buttons.length > 0 && (
                  <div className="mt-2 space-y-1.5 w-full max-w-[90%]">
                    {m.buttons.map((row, rIdx) => (
                      <div key={rIdx} className="flex gap-1.5">
                        {row.map((btn, bIdx) => {
                          if (btn.callback_data) {
                            return (
                              <button
                                key={bIdx}
                                disabled={busy}
                                onClick={() => sendCommand(btn.callback_data!)}
                                className="flex-1 py-2 px-2.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-200 text-[11px] font-semibold cursor-pointer transition"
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
                                className="flex-1 py-2 px-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold text-center"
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
                              className="flex-1 py-2 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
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
            ))}
            {busy && (
              <div className="text-xs font-mono text-sky-300 animate-pulse">
                Executing live on Stellar Protocol 30 Testnet...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Quick command chips + input */}
          <div className="p-3 border-t border-white/10 bg-black/50 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {["/start", "/oracles", "/links", "/vault", "/sep24", "/bridge 25"].map(
                (c) => (
                  <button
                    key={c}
                    disabled={busy}
                    onClick={() => sendCommand(c)}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-mono text-zinc-300 cursor-pointer"
                  >
                    {c}
                  </button>
                )
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendCommand(input);
              }}
              className="flex gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Type any command: /quote 100000, /pay 1001 15, /pqfreeze..."
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-black/60 border border-white/10 text-xs font-mono outline-none focus:border-sky-400"
              />
              <button
                disabled={busy}
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-black font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        </div>

        {/* Right: 100% Feature Parity Matrix + One-Click BotFather Setup */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-6 space-y-3.5">
            <h2 className="font-bold text-base flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              Web App ↔ Telegram 100% Parity Matrix
            </h2>
            <p className="text-xs text-zinc-400">
              Zero duplicated logic: both surfaces call{" "}
              <code>src/lib/orbit-service.ts</code>, and the full Next.js UI
              also runs natively inside Telegram as a Mini App.
            </p>
            <div className="divide-y divide-white/[0.06] text-xs">
              {PARITY_MATRIX.map((row) => (
                <div
                  key={row.feature}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  <span className="text-zinc-200 font-medium">{row.feature}</span>
                  <span className="font-mono text-[10px] text-sky-300 shrink-0">
                    {row.bot}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Terminal className="w-4 h-4 text-amber-400" />
              Connect Your Live @BotFather Bot
            </h3>
            <ol className="text-xs text-zinc-400 space-y-1.5 list-decimal list-inside">
              <li>
                Create a bot via <strong>@BotFather</strong> and copy the bot
                token.
              </li>
              <li>
                Set <code>TELEGRAM_BOT_TOKEN</code> and{" "}
                <code>NEXT_PUBLIC_APP_URL</code> (your HTTPS Railway domain) in
                environment variables.
              </li>
              <li>
                Click below to auto-register <code>/api/telegram/webhook</code>,
                all 12 slash commands, and the native{" "}
                <strong>Open ngPAY Orbit</strong> Mini App button.
              </li>
            </ol>

            <button
              type="button"
              onClick={handleRegisterWebhook}
              className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Register Live Webhook + Commands + Mini App Button
            </button>

            {setupMsg && (
              <div className="rounded-xl bg-black/40 border border-white/10 p-3 text-[11px] font-mono text-zinc-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span className="break-all">{setupMsg}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
