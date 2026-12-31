export interface HumanError {
  code: string;
  message: string;
  nextStep: string;
  actionLabel?: string;
  actionHref?: string;
}

/**
 * Translates any raw Stellar / Soroban / RPC / Zod / network exception into a
 * plain-English user message with a clear recovery step.
 * Shared across BOTH Web API/UI and Telegram Bot so no raw error ever leaks.
 */
export function humanizeError(
  raw: unknown,
  context?: {
    surface?: "checkout" | "links" | "vault" | "rails" | "wallet" | "bot" | "generic";
    linkId?: string;
  }
): HumanError {
  const text =
    typeof raw === "string"
      ? raw
      : raw instanceof Error
      ? raw.message
      : raw && typeof raw === "object" && "message" in raw
      ? String((raw as { message: unknown }).message)
      : "";

  const lower = text.toLowerCase();

  // 0. Vault-specific contract errors (ngpay_policy_vault). Codes overlap
  // with the router's, so these only apply on the vault surface.
  if (context?.surface === "vault") {
    if (lower.includes("error(contract, #9)") || lower.includes("allowancealreadyexists")) {
      return {
        code: "ALLOWANCE_ALREADY_EXISTS",
        message: "This person already has an allowance from you.",
        nextStep:
          "Nothing was changed or charged — their balance, spending so far and paused/running state are exactly as they were. Look the allowance up below to top it up or pause it, instead of starting a second one.",
        actionLabel: "Open Orbit Vault",
        actionHref: "/vault",
      };
    }
    if (lower.includes("error(contract, #11)") || lower.includes("pqfreezeexpired")) {
      return {
        code: "FREEZE_EXPIRED",
        message: "That spare-key pause request expired before it landed.",
        nextStep: "Tap the spare pause button again to sign a fresh one — each one is single-use and only valid for a few minutes.",
      };
    }
    if (
      lower.includes("error(contract, #12)") ||
      lower.includes("pqfreezereplay") ||
      lower.includes("error(contract, #10)") ||
      lower.includes("pqfreezemessageinvalid")
    ) {
      return {
        code: "FREEZE_NOT_ACCEPTED",
        message: "That spare-key pause request wasn't accepted — it may already have been used, or it was signed for a different allowance.",
        nextStep: "Sign a fresh pause request for this allowance and submit it promptly. No funds moved.",
      };
    }
    if (lower.includes("error(contract, #3)") || lower.includes("allowancenotfound")) {
      return {
        code: "ALLOWANCE_NOT_FOUND",
        message: "No allowance found for those two addresses.",
        nextStep: "Check both addresses are copied in full, or set the allowance up first.",
        actionLabel: "Open Orbit Vault",
        actionHref: "/vault",
      };
    }
    if (lower.includes("error(contract, #5)") || lower.includes("periodlimitexceeded")) {
      return {
        code: "CAP_EXCEEDED",
        message: "That would go over the most they can spend in the rolling period.",
        nextStep: "Try a smaller amount, or wait — each spend frees up again one period after it happened.",
      };
    }
    if (lower.includes("error(contract, #8)") || lower.includes("pqguardiannotset")) {
      return {
        code: "GUARDIAN_NOT_SET",
        message: "No spare pause key is set up for this allowance yet.",
        nextStep: "Create and save a spare pause key first, then try again.",
      };
    }
  }

  // 1. Contract Error #3 on ngpay_router = LinkNotFound
  if (
    lower.includes("error(contract, #3)") ||
    lower.includes("linknotfound") ||
    lower.includes("link_not_found") ||
    (context?.surface === "checkout" &&
      (lower.includes("not found") || lower.includes("simulation failed")))
  ) {
    return {
      code: "LINK_NOT_FOUND",
      message: "This invoice link doesn't exist.",
      nextStep: "Check the link, or contact the person who sent it.",
      actionLabel: "Go to ngPAY Orbit",
      actionHref: "/",
    };
  }

  // 1b. Asset mismatch (router Error #8): permanent, not transient —
  // retrying the same payment will never work, so say exactly that.
  if (
    lower.includes("asset_mismatch") ||
    lower.includes("assetmismatch") ||
    lower.includes("error(contract, #8)")
  ) {
    return {
      code: "ASSET_MISMATCH",
      message:
        "This link is set up to receive a different currency than the one you tried to pay with, so the payment can't go through this way.",
      nextStep:
        "No funds moved, and retrying the same way won't help. Pay with a wallet holding the currency this link accepts (shown on the checkout page), or ask the person who sent the link for one set up for your currency.",
    };
  }

  // 2. Contract Error #1 / #2 / #4 / #5 / #6 on Router or Vault
  if (lower.includes("error(contract, #1)") || lower.includes("invalid split") || lower.includes("10,000") || lower.includes("100%")) {
    return {
      code: "INVALID_SPLIT",
      message: "Your split percentages don't add up to 100%.",
      nextStep: "Adjust Wallet, Savings, and Spend so the total equals 100%, then try again.",
    };
  }

  if (lower.includes("error(contract, #4)") || lower.includes("paused") || lower.includes("inactive")) {
    return {
      code: "LINK_PAUSED",
      message: "This payment link is currently paused.",
      nextStep: "Contact the person who sent you this link before trying again.",
      actionLabel: "Go to ngPAY Orbit",
      actionHref: "/",
    };
  }

  if (lower.includes("frozen") || lower.includes("error(contract, #6)")) {
    return {
      code: "VAULT_FROZEN",
      message: "This spending budget is currently frozen.",
      nextStep: "The budget owner must unfreeze it before any more spending can happen.",
      actionLabel: "Open Orbit Vault",
      actionHref: "/vault",
    };
  }

  if (lower.includes("allowance") && (lower.includes("exceeded") || lower.includes("cap"))) {
    return {
      code: "CAP_EXCEEDED",
      message: "This payment would go over the budget's spending limit for this period.",
      nextStep: "Try a smaller amount or wait for the next budget window.",
    };
  }

  if (lower.includes("merchant") && lower.includes("not allowed")) {
    return {
      code: "MERCHANT_NOT_ALLOWED",
      message: "This recipient isn't on the budget's approved merchant list.",
      nextStep: "Ask the budget owner to approve this recipient address first.",
    };
  }

  // 3. Wallet rejection / extension missing / network mismatch
  if (
    lower.includes("user declined") ||
    lower.includes("rejected") ||
    lower.includes("cancelled") ||
    lower.includes("canceled") ||
    lower.includes("denied")
  ) {
    return {
      code: "WALLET_CANCELLED",
      message: "You cancelled the approval in your wallet.",
      nextStep: "No funds moved. Click again whenever you're ready to approve.",
    };
  }

  if (lower.includes("not detected") || lower.includes("not installed")) {
    return {
      code: "WALLET_NOT_INSTALLED",
      message: "We couldn't find that wallet extension in this browser.",
      nextStep:
        "Install the extension, choose Albedo (works in a browser tab), or try a free Testnet demo wallet.",
    };
  }

  if (lower.includes("wallet not connected") || lower.includes("connect a stellar wallet")) {
    return {
      code: "WALLET_REQUIRED",
      message: "You need a connected Stellar wallet to complete this action.",
      nextStep: "Connect an existing Stellar wallet or start a free Testnet demo wallet (takes about 30 seconds).",
    };
  }

  // 4. Address / validation errors (Zod or StrKey)
  if (
    lower.includes("startsWith") ||
    lower.includes("invalid address") ||
    lower.includes("publickey") ||
    lower.includes("g...") ||
    lower.includes("invalid_string") ||
    lower.includes("strkey") ||
    lower.includes("muxed")
  ) {
    return {
      code: "INVALID_ADDRESS",
      message: "That doesn't look like a valid Stellar address.",
      nextStep:
        "A Stellar wallet address is 56 characters long and starts with the letter G (for example, GABC…WXYZ). Double-check and paste the full address.",
    };
  }

  if (lower.includes("zod") || lower.includes("too_small") || lower.includes("too_big") || lower.includes("expected number")) {
    return {
      code: "INVALID_INPUT",
      message: "One of the values you entered isn't valid.",
      nextStep: "Check that your amount is greater than zero and every required field is filled in.",
    };
  }

  // 4a. Paid in the wrong asset for this link (contract AssetMismatch),
  // or our own pre-flight asset refusal. Say which currency the link
  // takes; never present it as a transient failure worth retrying as-is.
  if (
    lower.includes("assetmismatch") ||
    lower.includes("asset_mismatch") ||
    lower.includes("takes dollars (usdc), not xlm")
  ) {
    return {
      code: "LINK_ASSET_MISMATCH",
      message: "This payment link takes a different currency than the one you tried to pay with.",
      nextStep:
        "Nothing was sent. Check whether the link takes dollars (USDC) or XLM, then pay in that currency from a wallet that holds it.",
    };
  }

  // 4b. USDC trustline missing on a destination wallet
  if (
    lower.includes("trustline") ||
    lower.includes("op_no_trust") ||
    lower.includes("no trust")
  ) {
    return {
      code: "TRUSTLINE_REQUIRED",
      message: "A destination wallet hasn't accepted USDC yet, so USDC can't be sent to it.",
      nextStep:
        "Each destination (Wallet, Savings, Spend) must first accept USDC — that's called a trustline. The free Testnet demo wallet does this for you; for your own wallet, add a USDC trustline in your wallet app, then try again. No funds moved.",
    };
  }

  // 5. Account funding / Friendbot / balance issues
  if (lower.includes("friendbot") || lower.includes("temporarily busy")) {
    return {
      code: "FAUCET_BUSY",
      message: "The Stellar Testnet faucet is temporarily busy.",
      nextStep: "Wait 10 seconds and try again.",
    };
  }

  if (lower.includes("insufficient") || lower.includes("underfunded") || lower.includes("balance")) {
    return {
      code: "INSUFFICIENT_BALANCE",
      message: "Your Testnet wallet doesn't have enough test XLM for this amount.",
      nextStep: "Tap the Testnet top-up button to add free test XLM, or enter a smaller amount.",
    };
  }

  if (lower.includes("not found") && lower.includes("account")) {
    return {
      code: "ACCOUNT_NOT_ACTIVATED",
      message: "Your Testnet wallet hasn't been activated yet.",
      nextStep: "Tap the free Testnet top-up button once to activate it, then retry.",
    };
  }

  // 6. Rate / Oracle / SEP-24 / Bridge / Network errors
  if (lower.includes("staleprice") || lower.includes("excessivedeviation")) {
    return {
      code: "RATE_GUARD_TRIPPED",
      message: "Exchange-rate protection paused this quote because price feeds disagreed.",
      nextStep: "Wait a moment and refresh rates — ngPAY Orbit stops rather than guessing a bad rate.",
    };
  }

  if (
    lower.includes("fetch failed") ||
    lower.includes("networkerror") ||
    lower.includes("failed to fetch") ||
    lower.includes("timeout") ||
    lower.includes("aborted") ||
    lower.includes("econnrefused") ||
    lower.includes("502") ||
    lower.includes("503") ||
    lower.includes("504")
  ) {
    return {
      code: "NETWORK_UNAVAILABLE",
      message: "We couldn't reach the Stellar Testnet service right now.",
      nextStep: "Check your internet connection and try again in a few seconds.",
    };
  }

  if (lower.includes("10-digit") || lower.includes("nuban")) {
    return {
      code: "INVALID_NUBAN",
      message: "Enter a valid 10-digit Nigerian bank account number.",
      nextStep: "Double-check the account number and select your bank from the list.",
    };
  }

  if (lower.includes("paj_api_error") || lower.includes("paj_api_key_missing")) {
    if (lower.includes("401")) {
      return {
        code: "PAJ_AUTH_FAILED",
        message: "The Naira ramp partner couldn't accept this request right now.",
        nextStep: "This is a setup issue on our side, not something you did. No funds moved — please try again later.",
      };
    }
    if (lower.includes("bank") || lower.includes("account")) {
      return {
        code: "BANK_LOOKUP_FAILED",
        message: "Your Nigerian bank could not confirm that account number.",
        nextStep: "Double-check the selected bank and 10-digit NUBAN number, then try again.",
      };
    }
    if (lower.includes("chain") || lower.includes("mint") || lower.includes("stellar")) {
      return {
        code: "PAJ_CHAIN_UNAVAILABLE",
        message: "Stellar settlement is not enabled yet on this Paj Cash API key.",
        nextStep: "You can still preview NGN quotes; live Stellar settlement through this partner isn't switched on yet. No funds moved.",
      };
    }
    return {
      code: "PAJ_UNAVAILABLE",
      message: "Paj Cash could not process this Naira ramp request right now.",
      nextStep: "No funds moved. Double-check your amount and details, then try again.",
    };
  }

  if (lower.includes("sep-10") || lower.includes("sep-24") || lower.includes("anchor")) {
    return {
      code: "RAMP_UNAVAILABLE",
      message: "The Testnet cash-out partner didn't respond in time.",
      nextStep: "Try launching the Testnet ramp again in a few seconds.",
    };
  }

  // 7. Generic safe fallback — NEVER expose HostError, stack traces, JSON blobs, or technical jargon
  return {
    code: "ACTION_FAILED",
    message:
      context?.surface === "checkout"
        ? "We couldn't load or complete this payment right now."
        : context?.surface === "vault"
        ? "We couldn't update this spending budget right now."
        : context?.surface === "links"
        ? "We couldn't complete this payment link request right now."
        : context?.surface === "rails"
        ? "We couldn't fetch that exchange quote right now."
        : "Something went wrong while talking to Stellar Testnet.",
    nextStep: "No funds were lost. Wait a moment and try again, or head back to the home screen.",
    actionLabel: "Go to ngPAY Orbit",
    actionHref: "/",
  };
}

/**
 * Formats a HumanError as a clean single-block message for Telegram Bot replies.
 */
export function formatHumanErrorForBot(
  raw: unknown,
  context?: Parameters<typeof humanizeError>[1]
): string {
  const h = humanizeError(raw, { surface: "bot", ...context });
  return `${h.message}\n${h.nextStep}`;
}
