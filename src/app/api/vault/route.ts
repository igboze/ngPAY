import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getVaultState,
  runVaultDemoLifecycle,
} from "@/lib/orbit-service";
import {
  generatePqGuardianKeypair,
  PQ_FREEZE_CONTEXT,
  signPqEmergencyFreeze,
} from "@/lib/pq";
import { humanizeError } from "@/lib/human-errors";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sponsor = req.nextUrl.searchParams.get("sponsor")?.trim() || undefined;
  const beneficiary =
    req.nextUrl.searchParams.get("beneficiary")?.trim() || undefined;

  const state = await getVaultState({ sponsor, beneficiary });
  return NextResponse.json(state);
}

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("demo_lifecycle"),
    weeklyCapXlm: z.number().min(5).max(500).default(50),
    fundXlm: z.number().min(10).max(1000).default(100),
    spendXlm: z.number().min(1).max(500).default(20),
  }),
  z.object({
    action: z.literal("generate_pq_keys"),
  }),
  z.object({
    action: z.literal("sign_pq_freeze"),
    secretKeyHex: z.string().min(8064),
    sponsor: z.string().startsWith("G"),
    beneficiary: z.string().startsWith("G"),
    reason: z.string().max(120).optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = postSchema.parse(await req.json());

    if (body.action === "generate_pq_keys") {
      const keys = generatePqGuardianKeypair();
      return NextResponse.json({
        ok: true,
        algorithm: "NIST FIPS 204 ML-DSA-65",
        context: PQ_FREEZE_CONTEXT,
        publicKeyBytes: keys.publicKeyBytes.length,
        secretKeyBytes: keys.secretKeyBytes.length,
        publicKeyHex: keys.publicKeyHex,
        secretKeyHex: keys.secretKeyHex,
      });
    }

    if (body.action === "sign_pq_freeze") {
      const signed = signPqEmergencyFreeze({
        secretKeyHex: body.secretKeyHex,
        sponsor: body.sponsor,
        beneficiary: body.beneficiary,
        reason: body.reason,
      });
      return NextResponse.json({
        ok: true,
        context: signed.context,
        messageText: signed.messageText,
        messageHex: signed.messageHex,
        signatureHex: signed.signatureHex,
        signatureBytes: signed.signatureBytes.length,
      });
    }

    const result = await runVaultDemoLifecycle({
      weeklyCapXlm: body.weeklyCapXlm,
      fundXlm: body.fundXlm,
      spendXlm: body.spendXlm,
    });
    return NextResponse.json(result);
  } catch (err) {
    const human = humanizeError(err, { surface: "vault" });
    return NextResponse.json(
      {
        code: human.code,
        error: human.message,
        nextStep: human.nextStep,
      },
      { status: 400 }
    );
  }
}
