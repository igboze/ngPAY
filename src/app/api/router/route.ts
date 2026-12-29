import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import {
  encodeOrDecodeMuxed,
  getRouterLinkById,
  getRouterState,
  runRouterDemoPayExistingLink,
  runRouterDemoSplit,
} from "@/lib/orbit-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const linkIdParam = req.nextUrl.searchParams.get("linkId");
  const ownerParam = req.nextUrl.searchParams.get("owner") || undefined;

  try {
    if (linkIdParam) {
      const data = await getRouterLinkById(linkIdParam);
      return NextResponse.json(data);
    }
    const state = await getRouterState({ owner: ownerParam });
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to query ngpay_router",
      },
      { status: 500 }
    );
  }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("encode_muxed"),
    contractId: z.string().min(56).optional(),
    muxedId: z.union([z.string(), z.number()]),
  }),
  z.object({
    action: z.literal("decode_muxed"),
    wAddress: z.string().min(56),
  }),
  z.object({
    action: z.literal("demo_register_and_deposit"),
    title: z.string().min(2).max(60).default("Lagos Freelancer Split Invoice"),
    mode: z
      .enum(["PayForMe", "FreelancerInvoice", "GroupPool"])
      .default("FreelancerInvoice"),
    depositXlm: z.number().min(1).max(500).default(25),
    splitWalletBps: z.number().min(0).max(10000).default(3000),
    splitYieldBps: z.number().min(0).max(10000).default(4000),
    splitSpendBps: z.number().min(0).max(10000).default(3000),
  }),
  z.object({
    action: z.literal("demo_pay_link"),
    linkId: z.union([z.string(), z.number()]),
    amountXlm: z.number().min(1).max(500).default(15),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = postSchema.parse(await req.json());

    if (body.action === "encode_muxed") {
      const encoded = encodeOrDecodeMuxed("encode", {
        contractId: body.contractId,
        muxedId: body.muxedId,
      });
      const qrDataUrl = await QRCode.toDataURL(encoded.wAddress, {
        width: 220,
        margin: 2,
      });
      return NextResponse.json({ ...encoded, qrDataUrl });
    }

    if (body.action === "decode_muxed") {
      const decoded = encodeOrDecodeMuxed("decode", {
        wAddress: body.wAddress,
      });
      return NextResponse.json(decoded);
    }

    if (body.action === "demo_pay_link") {
      const result = await runRouterDemoPayExistingLink({
        linkId: String(body.linkId),
        amountXlm: body.amountXlm,
      });
      return NextResponse.json(result);
    }

    const result = await runRouterDemoSplit({
      title: body.title,
      mode: body.mode,
      depositXlm: body.depositXlm,
      splitWalletBps: body.splitWalletBps,
      splitYieldBps: body.splitYieldBps,
      splitSpendBps: body.splitSpendBps,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Router request failed" },
      { status: 400 }
    );
  }
}
