import { Bot, InlineKeyboard } from "grammy";
import { prisma } from "./db";
import { freezeVibedCard, listVibedCards, unfreezeVibedCard } from "./vibed";

let botInstance: Bot | null = null;

export function getTelegramBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

export function isTelegramConfigured(): boolean {
  return getTelegramBotToken().length > 10;
}

export function getAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(
    /\/$/,
    ""
  );
}

export function getTelegramBot(): Bot | null {
  const token = getTelegramBotToken();
  if (!token) return null;
  if (botInstance) return botInstance;

  const bot = new Bot(token);

  bot.command("start", async (ctx) => {
    const payload = ctx.match?.trim() || "";
    const tgId = ctx.from?.id?.toString();
    const tgUser = ctx.from?.username || null;
    const appUrl = getAppUrl();

    if (payload.startsWith("link_") && tgId) {
      const code = payload.replace("link_", "");
      const user = await prisma.user.findUnique({
        where: { telegramLinkCode: code },
      });
      if (user) {
        await prisma.user.update({
          where: { id: user.id },
          data: { telegramId: tgId, telegramUsername: tgUser },
        });
        await ctx.reply(
          [
            "✅ *ngPAY account linked!*",
            "",
            "You'll now receive instant 3-D Secure OTP codes, real-time virtual card spend alerts with 1-tap Freeze, and Naira/cross-chain notifications right here.",
          ].join("\n"),
          {
            parse_mode: "Markdown",
            reply_markup: new InlineKeyboard()
              .url("Open ngPAY App", appUrl)
              .row()
              .text("💳 My Virtual Cards", "cmd_cards")
              .text("🔗 Pay-for-Me Link", "cmd_paylink"),
          }
        );
        return;
      }
    }

    const fromBotBanner =
      payload === "from_bot"
        ? "🔥 *Welcome from your multi-chain trading bot!*\nBridge your Tron/BSC/Base/ETH profits straight into a Solana virtual card or trade US stocks with 1 click.\n\n"
        : "";

    await ctx.reply(
      `${fromBotBanner}🌍 *Welcome to ngPAY — Africa-to-Global Dollar OS on Solana*\n\n` +
        "• *Virtual Cards:* Online ($10.05) & Apple/Google Pay ($20.10)\n" +
        "• *Any-Chain Bridge:* Tron, BSC, Base, Arbitrum, ETH → Solana USDC (NEAR Intents)\n" +
        "• *Naira (₦) On/Off-Ramp & Trade with Naira:* Instant Nigerian bank rails (PAJ Cash)\n" +
        "• *Trade & Save:* Solana tokens, Tokenized US Stocks & $NGPAY\n\n" +
        "Open ngPAY to connect your account and tap *Link Telegram* for instant 3DS OTP codes.",
      {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard()
          .url("🚀 Launch ngPAY", `${appUrl}?ref=telegram`)
          .row()
          .url("💳 Get Virtual Card", `${appUrl}/cards`)
          .url("📈 Trade with Naira", `${appUrl}/trade`)
          .row()
          .text("💳 My Virtual Cards", "cmd_cards")
          .text("🇳🇬 Naira Rates", "cmd_naira"),
      }
    );
  });

  bot.command("cards", async (ctx) => {
    await sendUserCardsSummary(ctx);
  });

  bot.callbackQuery("cmd_cards", async (ctx) => {
    await ctx.answerCallbackQuery();
    await sendUserCardsSummary(ctx);
  });

  bot.command("paylink", async (ctx) => {
    const appUrl = getAppUrl();
    await ctx.reply(
      "🔗 *Create a Pay-for-Me, Diaspora, or Freelancer Invoice Link*\n\nAnyone can pay via Solana Pay, Solana Blinks (X), Tron/BSC/Base (NEAR Intents), or ₦ Naira to fund your virtual card directly.",
      {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().url(
          "Create ngPAY Link →",
          `${appUrl}/fund?tab=links`
        ),
      }
    );
  });

  bot.callbackQuery("cmd_paylink", async (ctx) => {
    await ctx.answerCallbackQuery();
    const appUrl = getAppUrl();
    await ctx.reply("Create a shareable Pay-for-Me or Invoice link:", {
      reply_markup: new InlineKeyboard().url(
        "Open Link Builder →",
        `${appUrl}/fund?tab=links`
      ),
    });
  });

  bot.command("trade", async (ctx) => {
    const appUrl = getAppUrl();
    await ctx.reply(
      "📈 *ngPAY Trade & Save Terminal*\n\nTrade Solana tokens, $NGPAY, and Tokenized US Stocks with USDC or directly with Naira (₦), then sweep profits straight to your virtual card or Nigerian bank.",
      {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().url(
          "Open Terminal →",
          `${appUrl}/trade`
        ),
      }
    );
  });

  bot.command("naira", async (ctx) => {
    const appUrl = getAppUrl();
    await ctx.reply(
      "🇳🇬 *NGN On/Off-Ramp & Trade with Naira*\n\nDeposit ₦ via Nigerian bank transfer (PAJ Cash) to fund virtual cards or buy Solana tokens & US stocks, or cash out USDC straight to your bank.",
      {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().url(
          "Open Naira Ramp →",
          `${appUrl}/fund?tab=naira`
        ),
      }
    );
  });

  bot.callbackQuery("cmd_naira", async (ctx) => {
    await ctx.answerCallbackQuery();
    const appUrl = getAppUrl();
    await ctx.reply("Open ngPAY Naira On/Off-Ramp:", {
      reply_markup: new InlineKeyboard().url(
        "₦ Ramp & Trade →",
        `${appUrl}/fund?tab=naira`
      ),
    });
  });

  bot.callbackQuery(/^freeze:(.+)$/, async (ctx) => {
    const cardId = ctx.match[1];
    const tgId = ctx.from?.id?.toString();
    const user = tgId
      ? await prisma.user.findUnique({ where: { telegramId: tgId } })
      : null;
    if (!user) {
      await ctx.answerCallbackQuery({ text: "Link your ngPAY account first." });
      return;
    }

    const owned = await prisma.cardRecord.findFirst({
      where: { vibedCardId: cardId, userId: user.id },
    });
    if (!owned) {
      await ctx.answerCallbackQuery({ text: "Virtual card not found." });
      return;
    }

    try {
      await freezeVibedCard(cardId);
      await prisma.cardRecord.update({
        where: { id: owned.id },
        data: { frozen: true, status: "frozen" },
      });
      await ctx.answerCallbackQuery({ text: "Virtual card frozen ❄️" });
      await ctx.reply(`❄️ Virtual card *${owned.label}* has been frozen.`, {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().text(
          "🔓 Unfreeze Card",
          `unfreeze:${cardId}`
        ),
      });
    } catch (err) {
      await ctx.answerCallbackQuery({
        text: err instanceof Error ? err.message : "Could not freeze card",
      });
    }
  });

  bot.callbackQuery(/^unfreeze:(.+)$/, async (ctx) => {
    const cardId = ctx.match[1];
    const tgId = ctx.from?.id?.toString();
    const user = tgId
      ? await prisma.user.findUnique({ where: { telegramId: tgId } })
      : null;
    if (!user) {
      await ctx.answerCallbackQuery({ text: "Link your ngPAY account first." });
      return;
    }

    const owned = await prisma.cardRecord.findFirst({
      where: { vibedCardId: cardId, userId: user.id },
    });
    if (!owned) {
      await ctx.answerCallbackQuery({ text: "Virtual card not found." });
      return;
    }

    try {
      await unfreezeVibedCard(cardId);
      await prisma.cardRecord.update({
        where: { id: owned.id },
        data: { frozen: false, status: "active" },
      });
      await ctx.answerCallbackQuery({ text: "Virtual card unfrozen ✅" });
      await ctx.reply(`✅ Virtual card *${owned.label}* is active again.`, {
        parse_mode: "Markdown",
      });
    } catch (err) {
      await ctx.answerCallbackQuery({
        text: err instanceof Error ? err.message : "Could not unfreeze card",
      });
    }
  });

  botInstance = bot;
  return bot;
}

async function sendUserCardsSummary(ctx: {
  from?: { id: number };
  reply: (text: string, opts?: Record<string, unknown>) => Promise<unknown>;
}) {
  const tgId = ctx.from?.id?.toString();
  const appUrl = getAppUrl();
  if (!tgId) return;

  const user = await prisma.user.findUnique({
    where: { telegramId: tgId },
    include: { cards: { orderBy: { createdAt: "desc" } } },
  });

  if (!user) {
    await ctx.reply(
      "Connect your Telegram inside ngPAY (*Settings → Link Telegram*) to see your virtual cards and get instant 3DS codes.",
      {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().url("Open ngPAY", appUrl),
      }
    );
    return;
  }

  let cards = user.cards;
  try {
    const remote = await listVibedCards(user.id);
    if (remote.data.length > 0 && cards.length === 0) {
      // Display remote cards if present
      const lines = remote.data.map(
        (c) =>
          `• *${c.name || "Virtual Card"}* (\`${c.last4 || "····"}\`) — ${c.status}`
      );
      await ctx.reply(`💳 *Your ngPAY Virtual Cards*\n\n${lines.join("\n")}`, {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().url("Manage Cards →", `${appUrl}/cards`),
      });
      return;
    }
  } catch {
    // Use DB list
  }

  if (cards.length === 0) {
    await ctx.reply(
      "You don't have an ngPAY virtual card yet. Spin up an Online Virtual Card ($10.05) or Apple/Google Pay Virtual Card ($20.10) in under a minute!",
      {
        reply_markup: new InlineKeyboard().url(
          "➕ Issue Virtual Card",
          `${appUrl}/cards`
        ),
      }
    );
    return;
  }

  const kb = new InlineKeyboard();
  const lines = cards.slice(0, 5).map((c) => {
    const icon = c.frozen ? "❄️" : c.activationPending ? "⏳" : "✅";
    kb.text(
      c.frozen ? `🔓 Unfreeze ${c.label}` : `❄️ Freeze ${c.label}`,
      `${c.frozen ? "unfreeze" : "freeze"}:${c.vibedCardId}`
    ).row();
    return `${icon} *${c.label}* (${c.type}) · \`${c.last4 || "pending"}\` — ${c.status}`;
  });
  kb.url("Open Full Card Hub →", `${appUrl}/cards`);

  await ctx.reply(`💳 *Your ngPAY Virtual Cards*\n\n${lines.join("\n")}`, {
    parse_mode: "Markdown",
    reply_markup: kb,
  });
}

export async function pushTelegramAlert(
  userId: string,
  message: string,
  cardIdForFreeze?: string
): Promise<boolean> {
  const bot = getTelegramBot();
  if (!bot) return false;

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.telegramId) return false;

    const kb = new InlineKeyboard();
    if (cardIdForFreeze) {
      kb.text("❄️ Freeze Virtual Card", `freeze:${cardIdForFreeze}`).row();
    }
    kb.url("Open ngPAY", `${getAppUrl()}/cards`);

    await bot.api.sendMessage(user.telegramId, message, {
      parse_mode: "Markdown",
      reply_markup: kb,
    });
    return true;
  } catch {
    return false;
  }
}
