import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getRouterLinkById } from "@/lib/orbit-service";
import { fromStroops } from "@/lib/format";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

/**
 * Server shell for the checkout page. The checkout itself is a client
 * component, but share previews and bad-link handling need the server:
 *
 * - generateMetadata puts the real link title, amount and asset into the
 *   page title / Open Graph / Twitter cards, so a shared /pay/<id> link
 *   previews as that invoice instead of the generic site card.
 * - A malformed id, or an id the router contract says does not exist
 *   (LinkNotFound, contract error #3), renders the branded not-found
 *   page server-side instead of the checkout shell. Known limitation:
 *   the root loading.tsx Suspense boundary starts streaming before this
 *   lookup resolves, so the HTTP status stays 200 (verified locally);
 *   a true 404 needs middleware or removing that boundary, both of
 *   which affect every route — not done here.
 * - A transient RPC failure does NOT 404 a possibly-valid link: the
 *   client checkout renders and shows its own retryable error.
 */
export const dynamic = "force-dynamic";

type LinkLookup =
  | { status: "found"; link: Record<string, unknown> }
  | { status: "not_found" }
  | { status: "unavailable" };

const lookupLink = cache(async (id: string): Promise<LinkLookup> => {
  if (!/^\d+$/.test(id) || BigInt(id) <= 0n) {
    return { status: "not_found" };
  }
  try {
    const data = await getRouterLinkById(id);
    return { status: "found", link: data.link as Record<string, unknown> };
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    if (/error\(contract, #3\)/i.test(text) || /linknotfound/i.test(text)) {
      return { status: "not_found" };
    }
    return { status: "unavailable" };
  }
});

function assetLabel(asset: unknown): string {
  if (asset === STELLAR_CONFIG.assets.usdcSac) return "USDC";
  if (asset === STELLAR_CONFIG.assets.xlmSac) return "XLM";
  return "practice money";
}

function amountLabel(stroops: unknown): string {
  const value = fromStroops(String(stroops ?? "0"));
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const result = await lookupLink(id);

  if (result.status === "not_found") {
    return {
      title: "Payment link not found",
      description:
        "This ngPAY Orbit payment link doesn't exist. Check the link, or ask the person who sent it to resend it. No money has moved.",
    };
  }
  if (result.status === "unavailable") {
    return {
      title: "Pay with ngPAY Orbit",
      description:
        "One payment link. Money that lands already sorted into ready money, savings and spending. Demo mode — practice money only, no real funds move yet.",
    };
  }

  const { link } = result;
  const linkTitle = String(link.title || `Payment link #${id}`).trim();
  const asset = assetLabel(link.asset);
  const target = amountLabel(link.target_amount);
  const funded = amountLabel(link.funded_amount);
  const split = [link.split_wallet_bps, link.split_yield_bps, link.split_spend_bps]
    .map((bps) => `${Math.round(Number(bps || 0) / 100)}%`)
    .join(" / ");
  const title = `${linkTitle} — pay ${target} ${asset}`;
  const description =
    `Pay ${target} ${asset} (${funded} ${asset} already in) and it sorts itself ` +
    `${split} into ready money, savings and spending. ` +
    `ngPAY Orbit demo mode — practice money on Stellar Testnet, no real funds move yet.`;

  return {
    title,
    description,
    openGraph: {
      title: `${title} · ngPAY Orbit`,
      description,
      type: "website",
      images: [
        {
          url: "/brand/og.png",
          width: 1200,
          height: 630,
          type: "image/png",
          alt: "ngPAY Orbit",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} · ngPAY Orbit`,
      description,
      images: ["/brand/og.png"],
    },
  };
}

export default async function PayLinkLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await lookupLink(id);
  if (result.status === "not_found") {
    notFound();
  }
  return <>{children}</>;
}
