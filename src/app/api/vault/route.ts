import { NextRequest, NextResponse } from "next/server";
import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  addressScVal,
  fetchRecentContractEvents,
  fundTestnetAccount,
  i128ScVal,
  invokeContractWithKeypair,
  u64ScVal,
} from "@/lib/soroban-client";
import { STELLAR_CONFIG, stellarExpertTxUrl } from "@/lib/stellar-config";
import { toStroops } from "@/lib/format";

export const dynamic = "force-dynamic";

function serializeBigInts<T>(obj: T): T {
  return JSON.parse(
    JSON.stringify(obj, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

export async function GET() {
  const vaultId = STELLAR_CONFIG.contracts.policyVault;
  if (!vaultId) {
    return NextResponse.json({ deployed: false, vaultContractId: null, events: [] });
  }

  const events = await fetchRecentContractEvents([vaultId], 15);
  return NextResponse.json({
    deployed: true,
    vaultContractId: vaultId,
    events: serializeBigInts(events),
  });
}

const demoSchema = z.object({
  action: z.literal("demo_lifecycle"),
  weeklyCapXlm: z.number().min(5).max(500).default(50),
  fundXlm: z.number().min(10).max(1000).default(100),
  spendXlm: z.number().min(1).max(500).default(20),
});

export async function POST(req: NextRequest) {
  try {
    const body = demoSchema.parse(await req.json());
    const vaultId = STELLAR_CONFIG.contracts.policyVault;
    if (!vaultId) {
      return NextResponse.json(
        { error: "ngpay_policy_vault contract ID is not configured yet." },
        { status: 503 }
      );
    }

    const sponsorKp = Keypair.random();
    const beneficiaryKp = Keypair.random();
    const merchantKp = Keypair.random();

    const funded = await Promise.all([
      fundTestnetAccount(sponsorKp.publicKey()),
      fundTestnetAccount(beneficiaryKp.publicKey()),
      fundTestnetAccount(merchantKp.publicKey()),
    ]);
    if (!funded[0] || !funded[1]) {
      return NextResponse.json(
        { error: "Stellar Testnet Friendbot is temporarily busy — retry shortly." },
        { status: 502 }
      );
    }

    const xlmSac = STELLAR_CONFIG.assets.xlmSac;
    const allowlistScVal = xdr.ScVal.scvVec([addressScVal(merchantKp.publicKey())]);

    // 1. Sponsor creates & funds a delegated allowance policy on-chain
    const createRes = await invokeContractWithKeypair({
      keypair: sponsorKp,
      contractId: vaultId,
      method: "create_allowance",
      args: [
        addressScVal(sponsorKp.publicKey()),
        addressScVal(beneficiaryKp.publicKey()),
        addressScVal(xlmSac),
        u64ScVal(7 * 86_400),
        i128ScVal(toStroops(body.weeklyCapXlm)),
        i128ScVal(toStroops(body.fundXlm)),
        allowlistScVal,
      ],
    });

    // 2. Beneficiary spends within weekly cap directly to allowlisted merchant (no sponsor signature needed!)
    const spendAmount = Math.min(body.spendXlm, body.weeklyCapXlm);
    const spendRes = await invokeContractWithKeypair({
      keypair: beneficiaryKp,
      contractId: vaultId,
      method: "spend_allowance",
      args: [
        addressScVal(beneficiaryKp.publicKey()),
        addressScVal(sponsorKp.publicKey()),
        addressScVal(merchantKp.publicKey()),
        i128ScVal(toStroops(spendAmount)),
      ],
    });

    // 3. Sponsor registers a Protocol 30 CAP-87 ML-DSA-65 (1952-byte FIPS 204) guardian key
    const samplePqPubkey = Buffer.alloc(1952, 0x42);
    const pqRes = await invokeContractWithKeypair({
      keypair: sponsorKp,
      contractId: vaultId,
      method: "set_pq_guardian",
      args: [
        addressScVal(sponsorKp.publicKey()),
        nativeToScVal(samplePqPubkey, { type: "bytes" }),
      ],
    });

    // 4. Sponsor executes 1-tap instant freeze
    const freezeRes = await invokeContractWithKeypair({
      keypair: sponsorKp,
      contractId: vaultId,
      method: "set_frozen",
      args: [
        addressScVal(sponsorKp.publicKey()),
        addressScVal(beneficiaryKp.publicKey()),
        nativeToScVal(true, { type: "bool" }),
      ],
    });

    return NextResponse.json({
      ok: true,
      accounts: {
        sponsor: sponsorKp.publicKey(),
        beneficiary: beneficiaryKp.publicKey(),
        merchant: merchantKp.publicKey(),
      },
      txs: {
        createAllowance: {
          hash: createRes.hash,
          explorerUrl: stellarExpertTxUrl(createRes.hash),
        },
        spendAllowance: {
          hash: spendRes.hash,
          explorerUrl: stellarExpertTxUrl(spendRes.hash),
        },
        setPqGuardian: {
          hash: pqRes.hash,
          explorerUrl: stellarExpertTxUrl(pqRes.hash),
        },
        freezeVault: {
          hash: freezeRes.hash,
          explorerUrl: stellarExpertTxUrl(freezeRes.hash),
        },
      },
      policyAfterFreeze: serializeBigInts(freezeRes.returnValue),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Vault lifecycle demo failed" },
      { status: 400 }
    );
  }
}
