export const STROOPS_PER_UNIT = 10_000_000; // 7 decimals standard on Stellar

export function toStroops(amount: number): bigint {
  return BigInt(Math.round(amount * STROOPS_PER_UNIT));
}

export function fromStroops(stroops: bigint | number | string): number {
  return Number(BigInt(stroops)) / STROOPS_PER_UNIT;
}

export function formatUsd(amount: number | null | undefined, digits = 2): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "$0.00";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

export function formatNgn(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "₦0";
  }
  return `₦${new Intl.NumberFormat("en-NG", {
    maximumFractionDigits: 0,
  }).format(Math.round(amount))}`;
}

/**
 * Formats basis points (e.g. 150) as plain-English percentage ("≈1.5% spread").
 */
export function formatSpreadPercent(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || Number.isNaN(bps)) {
    return "protected";
  }
  const pct = bps / 100;
  return `≈${pct < 0.1 && pct > 0 ? pct.toFixed(2) : pct.toFixed(1)}% spread`;
}

/**
 * Formats an XLM amount with fiat equivalents first (NGN + USD), never bare XLM.
 * Used across both Web UI and Telegram Bot messages.
 */
export function formatFiatFirstFromXlm(
  xlm: number,
  rates: { ngnPerUsd: number; xlmUsd: number },
  preferred: "NGN" | "USD" = "USD"
): {
  primaryFiat: string;
  secondaryFiat: string;
  fiatPair: string;
  xlmText: string;
  combined: string;
} {
  const safeXlm = Number.isFinite(xlm) ? xlm : 0;
  const usd = safeXlm * (rates.xlmUsd || 0.11);
  const ngn = usd * (rates.ngnPerUsd || 1400);
  const usdStr = formatUsd(usd, usd > 0 && usd < 0.05 ? 4 : 2);
  const ngnStr = formatNgn(ngn);
  const primaryFiat = preferred === "NGN" ? ngnStr : usdStr;
  const secondaryFiat = preferred === "NGN" ? usdStr : ngnStr;
  const xlmText = `${safeXlm < 0.01 && safeXlm > 0 ? safeXlm.toFixed(4) : safeXlm.toFixed(2)} XLM`;
  return {
    primaryFiat,
    secondaryFiat,
    fiatPair: `${primaryFiat} (${secondaryFiat})`,
    xlmText,
    combined: `${primaryFiat} (${secondaryFiat} · ${xlmText})`,
  };
}

export function shortenStellar(addr: string | null | undefined, chars = 5): string {
  if (!addr) return "";
  if (addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}
