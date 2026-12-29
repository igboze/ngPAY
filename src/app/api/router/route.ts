import { NextRequest, NextResponse } from "next/server";
import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import QRCode from "qrcode";
import { z } from "zod";
import {
  addressScVal,
  fetchRecentContractEvents,
  fundTestnetAccount,
  i128ScVal,
  invokeContractWithKeypair,
  simulateRead,
  u32ScVal,
  u64ScVal,
} from "@/lib/soroban-client";
import {
  buildSep0007PayUri,
  decodeMuxedContractAddress,
  encodeMuxedContractAddress,
  muxedContractToScVal,
} from "@/lib/muxed";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "@/lib/stellar-config";
import { toStroops } from "@/lib/format";

export const dynamic = "force-dynamic";

function serializeBigInts<T>(obj: T): T {
  return JSON.parse(
    JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

export async function GET(req: NextRequest) {
  const routerId = STELLAR_CONFIG.contracts.router;
  if (!routerId) {
    return NextResponse.json({
      deployed: false,
      routerContractId: null,
      stats: { total_links: "0", total_deposits: "0", total_volume: "0" },
      links: [],
      events: [],
    });
  }

  const linkIdParam = req.nextUrl.searchParams.get("linkId");
  const ownerParam = req.nextUrl.searchParams.get("owner");

  try {
    if (linkIdParam) {
      const link = await simulateRead<Record<string, unknown>>(
        routerId,
        "get_link",
        [u64ScVal(BigInt(linkIdParam))]
      );
      const muxedAddress = encodeMuxedContractAddress(routerId, BigInt(linkIdParam));
      const sep0007Uri = buildSep0007PayUri({
        destination: muxedAddress,
        memo: `ngPAY #${linkIdParam}`,
      });
      const qrDataUrl = await QRCode.toDataURL(sep0007Uri, {
        width: 240,
        margin: 2,
      });
      return NextResponse.json({
        deployed: true,
        routerContractId: routerId,
        link: serializeBigInts(link),
        muxedAddress,
        sep0007Uri,
        qrDataUrl,
      });
    }

    const [stats, events] = await Promise.all([
      simulateRead<{
        total_links: bigint;
        total_deposits: bigint;
        total_volume: bigint;
      }>(routerId, "get_stats").catch(() => ({
        total_links: 0n,
        total_deposits: 0n,
        total_volume: 0n,
      })),
      fetchRecentContractEvents([routerId], 15),
    ]);

    const totalLinks = Number(stats.total_links || 0n);
    const links: Array<Record<string, unknown>> = [];

    if (ownerParam && ownerParam.startsWith("G")) {
      const ids = await simulateRead<bigint[]>(routerId, "get_owner_links", [
        addressScVal(ownerParam),
      ]).catch(() => []);
      for (const id of ids.slice(-10).reverse()) {
        const rec = await simulateRead<Record<string, unknown>>(
          routerId,
          "get_link",
          [u64ScVal(id)]
        ).catch(() => null);
        if (rec) {
          links.push({
            ...serializeBigInts(rec),
            muxedAddress: encodeMuxedContractAddress(routerId, id),
          });
        }
      }
    } else if (totalLinks > 0) {
      const latestId = 1000 + totalLinks;
      const start = Math.max(1001, latestId - 7);
      for (let id = latestId; id >= start; id--) {
        const rec = await simulateRead<Record<string, unknown>>(
          routerId,
          "get_link",
          [u64ScVal(id)]
        ).catch(() => null);
        if (rec) {
          links.push({
            ...serializeBigInts(rec),
            muxedAddress: encodeMuxedContractAddress(routerId, id),
          });
        }
      }
    }

    return NextResponse.json({
      deployed: true,
      routerContractId: routerId,
      stats: serializeBigInts(stats),
      links,
      events: serializeBigInts(events),
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to query ngpay_router",
      },
      { status: 500 }
    );
  }
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("encode_muxed"),
    contractId: z.string().min(56),
    muxedId: z.union([z.string(), z.number()]),
  }),
  z.object({
    action: z.literal("decode_muxed"),
    wAddress: z.string().min(56),
  }),
  z.object({
    action: z.literal("demo_register_and_deposit"),
    title: z.string().min(2).max(60).default("Lagos Freelancer Split Invoice"),
    mode: z.enum(["PayForMe", "FreelancerInvoice", "GroupPool"]).default("FreelancerInvoice"),
    depositXlm: z.number().min(1).max(500).default(25),
    splitWalletBps: z.number().min(0).max(10000).default(3000),
    splitYieldBps: z.number().min(0).max(10000).default(4000),
    splitSpendBps: z.number().min(0).max(10000).default(3000),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = postSchema.parse(await req.json());

    if (body.action === "encode_muxed") {
      const wAddress = encodeMuxedContractAddress(body.contractId, body.muxedId);
      const qrDataUrl = await QRCode.toDataURL(wAddress, { width: 220, margin: 2 });
      return NextResponse.json({ wAddress, qrDataUrl });
    }

    if (body.action === "decode_muxed") {
      const decoded = decodeMuxedContractAddress(body.wAddress);
      return NextResponse.json(decoded);
    }

    // 1-Click Live Testnet Judge Demo:
    // Funds ephemeral Testnet accounts via Friendbot, calls `register_link` + CAP-84 `deposit_muxed`
    // on the REAL deployed `ngpay_router` contract and returns verifiable Stellar Expert tx hashes!
    const routerId = STELLAR_CONFIG.contracts.router;
    if (!routerId) {
      return NextResponse.json(
        { error: "ngpay_router contract ID is not configured yet." },
        { status: 503 }
      );
    }
    if (body.splitWalletBps + body.splitYieldBps + body.splitSpendBps !== 10_000) {
      return NextResponse.json(
        { error: "Split basis points must sum to exactly 10,000 (100%)." },
        { status: 400 }
      );
    }

    const ownerKp = Keypair.random();
    const payerKp = Keypair.random();
    const yieldKp = Keypair.random();
    const spendKp = Keypair.random();

    // Fund all 4 accounts on Stellar Testnet via Friendbot in parallel
    const funded = await Promise.all([
      fundTestnetAccount(ownerKp.publicKey()),
      fundTestnetAccount(payerKp.publicKey()),
      fundTestnetAccount(yieldKp.publicKey()),
      fundTestnetAccount(spendKp.publicKey()),
    ]);
    if (!funded[0] || !funded[1]) {
      return NextResponse.json(
        { error: "Stellar Testnet Friendbot is temporarily busy — retry in a few seconds." },
        { status: 502 }
      );
    }

    const modeScVal = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(body.mode)]);
    const targetStroops = toStroops(body.depositXlm * 2);
    const depositStroops = toStroops(body.depositXlm);
    const assetSac = STELLAR_CONFIG.assets.xlmSac;

    const reg = await invokeContractWithKeypair({
      keypair: ownerKp,
      contractId: routerId,
      method: "register_link",
      args: [
        addressScVal(ownerKp.publicKey()),
        modeScVal,
        nativeToScVal(body.title, { type: "string" }),
        addressScVal(assetSac),
        i128ScVal(targetStroops),
        u32ScVal(body.splitWalletBps),
        u32ScVal(body.splitYieldBps),
        u32ScVal(body.splitSpendBps),
        addressScVal(yieldKp.publicKey()),
        addressScVal(spendKp.publicKey()),
      ],
    });

    const linkId = BigInt(String(reg.returnValue ?? 1001));
    const wAddress = encodeMuxedContractAddress(routerId, linkId);

    // Execute CAP-84 `deposit_muxed` passing the `W...` MuxedAddress directly to Soroban!
    const dep = await invokeContractWithKeypair({
      keypair: payerKp,
      contractId: routerId,
      method: "deposit_muxed",
      args: [
        addressScVal(payerKp.publicKey()),
        muxedContractToScVal(routerId, linkId),
        addressScVal(assetSac),
        i128ScVal(depositStroops),
      ],
    });

    return NextResponse.json({
      ok: true,
      linkId: linkId.toString(),
      muxedAddress: wAddress,
      accounts: {
        owner: ownerKp.publicKey(),
        payer: payerKp.publicKey(),
        yieldVault: yieldKp.publicKey(),
        spendSink: spendKp.publicKey(),
      },
      registerTx: {
        hash: reg.hash,
        explorerUrl: stellarExpertTxUrl(reg.hash),
      },
      depositMuxedTx: {
        hash: dep.hash,
        explorerUrl: stellarExpertTxUrl(dep.hash),
      },
      split: serializeBigInts(dep.returnValue),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Router request failed" },
      { status: 400 }
    );
  }
}
