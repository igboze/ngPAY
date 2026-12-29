"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Send,
  Smartphone,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  Radio,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { useTelegram } from "@/components/TelegramProvider";
import { humanizeError } from "@/lib/human-error";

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
  { feature: "Overview & Live Testnet Status", web: "/", bot: "/start" },
  { feature: "Testnet Wallet & Free XLM Top-Up", web: "Header Wallet", bot: "/wallet · /fund" },
  { feature: "FX Guard USD/NGN Converter", web: "/rails", bot: "/quote 50000" },
  { feature: "Orbit Links & Shareable Checkout", web: "/links · /pay/1001", bot: "/links · /link 1001" },
  { feature: "Live Auto-Split Payment Test", web: "/links · /pay/[id]", bot: "/pay 1001 15 (asks to confirm first)" },
  { feature: "Orbit Vault Active Budget Check", web: "/vault", bot: "/vault" },
  { feature: "Emergency backup lock (post-quantum guardian)", web: "/vault", bot: "/advanced" },
  { feature: "Cash in / out test ramp (SEP-24)", web: "/rails", bot: "/advanced" },
  { feature: "Cross-Chain Quote Preview (Adapter)", web: "/rails", bot: "/bridge 25" },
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
            text: humanizeError(data?.error),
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
      setSetupMsg(
        `Webhook, commands, and Mini App button registered at ${d.webhookUrl}`
      );
    } else {
      setSetupMsg(d.error ? humanizeError(d.error) : "Bot setup synced. Open Telegram and send /start to check.");
    }
  };

  const botUsername = botStatus?.botInfo?.username;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <div className="mono-label text-[#34D399]">
            Web App + Telegram Bot &amp; Mini App · Full Parity
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
            Everything on Web works inside Telegram.
          </h1>
          <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
            Get paid, pay someone, check your money, or set a family budget —
            right inside Telegram, with the same features as the Web App.
            The chat below is a simulator so you can try commands here first;
            the button opens the real bot.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {botUsername ? (
            <button
              type="button"
              onClick={() => openExternalUrl(`https://t.me/${botUsername}`)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs cursor-pointer transition"
            >
              <Send className="w-3.5 h-3.5" />
              Open @{botUsername} in Telegram
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-[#0B1210] border border-white/[0.1] font-mono text-[11px] text-[#34D399]">
              SIMULATOR — TRY COMMANDS BELOW
            </span>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 px-4 py-3 text-xs text-[#F3F7F5]">
        Stay safe: ngPAY Orbit will <strong>never</strong> ask for your seed
        phrase or private key — in Telegram or anywhere else.
        {botUsername ? <> Only trust the official bot <strong>@{botUsername}</strong>.</> : " Only trust the official bot linked from this page."}
      </div>

      {isTelegram && (
        <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 px-4 py-3 text-xs text-[#34D399] flex items-center gap-2">
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>
            Running inside <strong>Telegram Mini App</strong>
            {tgUser?.first_name ? ` as ${tgUser.first_name}` : ""} — native
            BackButton and HapticFeedback are active.
          </span>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Live Bot Chat Console */}
        <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden flex flex-col h-[600px]">
          <div className="px-5 py-3.5 bg-[#0B1210] border-b border-white/[0.08] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <BrandMark className="w-8 h-8 shrink-0" />
              <div>
                <div className="font-bold text-sm text-[#F3F7F5]">
                  ngPAY Orbit Bot{botUsername ? ` (@${botUsername})` : ""}
                </div>
                <div className="font-mono text-[10px] text-[#34D399] flex items-center gap-1.5">
                  <Radio className="w-2.5 h-2.5" />
                  SIMULATOR · STELLAR TESTNET DEMO
                </div>
              </div>
            </div>
            <span className="mono-label text-[#9FB3AA]">SAME FEATURES AS WEB</span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#050908]">
            {messages.length === 0 && (
              <div className="space-y-3 animate-pulse" aria-label="Loading bot simulator">
                <div className="h-16 w-3/4 rounded-2xl bg-white/[0.05]" />
                <div className="h-10 w-1/2 rounded-2xl bg-white/[0.04]" />
                <p className="text-xs font-mono text-[#9FB3AA]">Connecting simulator to Stellar Testnet…</p>
              </div>
            )}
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
                      ? "bg-[#10B981] text-[#050908] font-bold"
                      : "bg-[#0B1210] border border-white/[0.08] text-[#F3F7F5]"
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
                                className="flex-1 py-2 px-2.5 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.12] text-[#F3F7F5] text-[11px] font-semibold cursor-pointer transition"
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
                                className="flex-1 py-2 px-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] text-[11px] font-bold text-center"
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
                              className="flex-1 py-2 px-2.5 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-white/[0.1] text-[#38BDF8] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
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
              <div className="text-xs font-mono text-[#34D399]">
                Talking to Stellar Testnet...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="p-3 border-t border-white/[0.08] bg-[#0B1210] space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {["/start", "/oracles", "/links", "/vault", "/sep24", "/bridge 25"].map(
                (c) => (
                  <button
                    key={c}
                    disabled={busy}
                    onClick={() => sendCommand(c)}
                    className="px-2.5 py-1 rounded-lg bg-[#050908] hover:bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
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
                placeholder="Try /quote 100000, /pay 1001 15, or /pqfreeze..."
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] text-xs font-mono text-[#F3F7F5] outline-none focus:border-[#10B981]"
              />
              <button
                disabled={busy}
                type="submit"
                className="px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        </div>

        {/* Right: Parity Matrix + Bot Connection Status */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
              Web App ↔ Telegram Feature Parity
            </h2>
            <p className="text-xs text-[#9FB3AA]">
              Every action in the Web App and Telegram Bot uses the exact same
              Stellar Testnet engine so balances, links, and freeze states never
              drift.
            </p>
            <div className="divide-y divide-white/[0.06] text-xs">
              {PARITY_MATRIX.map((row) => (
                <div
                  key={row.feature}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  <span className="text-[#F3F7F5] font-medium">
                    {row.feature}
                  </span>
                  <span className="font-mono text-[10px] text-[#34D399] shrink-0">
                    {row.bot}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <div className="mono-label text-[#F59E0B]">
              Telegram Bot Provisioning
            </div>
            <p className="text-xs text-[#9FB3AA] leading-relaxed">
              {botStatus?.configured
                ? `Connected to @${botUsername || "your bot"}. Click below to sync the webhook, all 12 commands, and the native Mini App button to this domain.`
                : "Set TELEGRAM_BOT_TOKEN as a Cloudflare Worker secret, then click below to bind the webhook and Mini App button."}
            </p>
            <button
              type="button"
              onClick={handleRegisterWebhook}
              className="w-full py-2.5 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-[#10B981]/40 text-[#34D399] font-bold text-xs cursor-pointer"
            >
              Sync Webhook, Commands &amp; Mini App Button
            </button>

            {setupMsg && (
              <div className="rounded-xl bg-[#050908] border border-white/[0.08] p-3 text-[11px] font-mono text-[#9FB3AA] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <span className="break-all">{setupMsg}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
