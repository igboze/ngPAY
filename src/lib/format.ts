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

export function shortenStellar(addr: string | null | undefined, chars = 5): string {
  if (!addr) return "";
  if (addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

/** Fiat equivalent of an XLM amount, e.g. "≈ $2.20 · ₦3,080". */
export function xlmFiatEquivalent(
  xlm: number,
  xlmUsd: number,
  ngnPerUsd: number
): string {
  if (!Number.isFinite(xlm) || !xlmUsd) return "";
  const usd = xlm * xlmUsd;
  return `≈ ${formatUsd(usd)} · ${formatNgn(usd * (ngnPerUsd || 0))}`;
}

/** "148 bps" -> "≈1.48% spread (148 bps)" plain-English first. */
export function bpsPlain(bps: number | null | undefined): string {
  const v = bps ?? 0;
  return `≈${(v / 100).toFixed(2)}% spread (${v} bps)`;
}
