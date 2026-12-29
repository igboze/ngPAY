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
import { humanizeError } from "@/lib/human-errors";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const linkIdParam = req.nextUrl.searchParams.get("linkId");
  const ownerParam = req.nextUrl.searchParams.get("owner") || undefined;

  try {
    if (linkIdParam) {
      if (!/^\d+$/.test(linkIdParam.trim())) {
        return NextResponse.json(
          {
            code: "LINK_NOT_FOUND",
            error: "This invoice link doesn't exist.",
            nextStep: "Check the link, or contact the person who sent it.",
          },
          { status: 404 }
        );
      }
      const data = await getRouterLinkById(linkIdParam.trim());
      return NextResponse.json(data);
    }
    const state = await getRouterState({ owner: ownerParam });
    return NextResponse.json(state);
  } catch (err) {
    const human = humanizeError(err, {
      surface: linkIdParam ? "checkout" : "links",
      linkId: linkIdParam || undefined,
    });
    const status = human.code === "LINK_NOT_FOUND" ? 404 : 500;
    return NextResponse.json(
      {
        code: human.code,
        error: human.message,
        nextStep: human.nextStep,
      },
      { status }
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
    title: z.string().min(2).max(60).default("Sample Payment Link"),
    mode: z
      .enum(["PayForMe", "FreelancerInvoice", "GroupPool"])
      .default("FreelancerInvoice"),
    depositXlm: z.number().min(1).max(500).default(25),
    splitWalletBps: z.number().min(0).max(10000).default(6000),
    splitYieldBps: z.number().min(0).max(10000).default(2500),
    splitSpendBps: z.number().min(0).max(10000).default(1500),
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
    const human = humanizeError(err, { surface: "links" });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 400 }
    );
  }
}
