/**
 * Human error translation: raw exception / contract strings must never reach
 * a user (web or Telegram). Every failure becomes a plain sentence plus a
 * next step. Keep the raw error in server logs only.
 */
export function humanizeError(err: unknown, context?: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const lower = raw.toLowerCase();

  if (
    lower.includes("hosterror") ||
    lower.includes("error(contract") ||
    lower.includes("not found") ||
    lower.includes("does not exist") ||
    lower.includes("missing")
  ) {
    return context === "checkout"
      ? "This payment link doesn't exist on Stellar Testnet. Check the link for typos, or contact the person who sent it to you."
      : "We couldn't find that on Stellar Testnet. Check the details and try again.";
  }
  if (lower.includes("insufficient") || lower.includes("underfunded") || lower.includes("balance")) {
    return "There isn't enough Testnet XLM in this wallet for that amount. Add free Testnet XLM and try again.";
  }
  if (lower.includes("reject") || lower.includes("declined") || lower.includes("cancel") || lower.includes("denied")) {
    return "You cancelled the wallet confirmation, so nothing was sent. You can try again whenever you're ready.";
  }
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("network") || lower.includes("fetch") || lower.includes("econn") || lower.includes("503") || lower.includes("502")) {
    return "The Stellar Testnet network didn't respond in time. Nothing was sent — wait a moment and try again.";
  }
  if (lower.includes("frozen") || lower.includes("freeze")) {
    return "This budget is currently locked by its emergency guardian, so spending is paused. The budget owner can unlock it in Orbit Vault.";
  }
  if (lower.includes("cap") || lower.includes("allowance") || lower.includes("exceed") || lower.includes("limit")) {
    return "That amount is over the spending limit set for this budget. Try a smaller amount, or ask the budget owner to raise the limit.";
  }
  if (lower.includes("invalid") && (lower.includes("address") || lower.includes("strkey") || lower.includes("checksum"))) {
    return "That wallet address doesn't look right. Stellar addresses start with G and are 56 characters — copy it again and check for missing characters.";
  }
  if (lower.includes("stale") || lower.includes("deviation") || lower.includes("oracle") || lower.includes("spread")) {
    return "Our exchange-rate safety check paused this because price feeds disagreed. Nothing was sent — try again in a minute.";
  }
  if (lower.includes("unauthorized") || lower.includes("not authorized") || lower.includes("signature")) {
    return "Your wallet didn't approve that action, so nothing was sent. Reconnect your wallet and try again.";
  }
  // Already-human short messages from our own validation pass through.
  if (raw && raw.length <= 160 && !/[{}<>]|0x[0-9a-f]{8}|Error\(|HostError|ScVal|stack/i.test(raw)) {
    return raw;
  }
  return "Something went wrong and nothing was sent. Please try again — if it keeps happening, contact support from the footer links.";
}

/** Basic Stellar G... account address shape check with a human message. */
export function validateGAddress(value: string): string | null {
  const v = value.trim();
  if (!v) return "Enter a Stellar wallet address (it starts with G).";
  if (!v.startsWith("G")) return "Stellar wallet addresses start with G. Check you copied the right address.";
  if (v.length !== 56) return `That address is ${v.length} characters — Stellar addresses are 56. A character may be missing.`;
  if (!/^G[A-Z2-7]{55}$/.test(v)) return "That address contains characters Stellar doesn't use. Copy it again from the wallet.";
  return null;
}
