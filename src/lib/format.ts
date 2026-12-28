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

export function formatCompactUsd(amount: number | null | undefined): string {
  if (!amount || Number.isNaN(amount)) return "$0";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatTokenPrice(price: number | null | undefined): string {
  if (!price || Number.isNaN(price)) return "$0.00";
  if (price >= 1) return formatUsd(price, 2);
  if (price >= 0.01) return formatUsd(price, 4);
  return `$${price.toFixed(7).replace(/0+$/, "")}`;
}

export function shortenAddress(addr: string | null | undefined, chars = 4): string {
  if (!addr) return "";
  if (addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

export function formatCardNumber(num: string): string {
  return num.replace(/\D/g, "").replace(/(.{4})/g, "$1 ").trim();
}
