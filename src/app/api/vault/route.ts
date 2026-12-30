import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getVaultState,
  runVaultDemoLifecycle,
} from "@/lib/orbit-service";
import { humanizeError } from "@/lib/human-errors";

export const dynamic = "force-dynamic";

/**
 * Custody invariant (docs/threat-model.md): a user's ML-DSA-65 guardian
 * secret must never reach this server. Keygen + freeze signing happen
 * client-side only (src/app/vault/page.tsx + src/lib/pq.ts); only the
 * public key and signatures are submitted, via /api/tx contract calls.
 * This route therefore has NO generate-keys / sign-freeze action, and the
 * strict schema rejects any payload carrying secret fields. The remaining
 * POST action is the guided Testnet walkthrough, which uses its own
 * ephemeral server-generated demo accounts/keys — never user secrets.
 */

export async function GET(req: NextRequest) {
  const sponsor = req.nextUrl.searchParams.get("sponsor")?.trim() || undefined;
  const beneficiary =
    req.nextUrl.searchParams.get("beneficiary")?.trim() || undefined;

  const state = await getVaultState({ sponsor, beneficiary });
  return NextResponse.json(state);
}

const postSchema = z
  .object({
    action: z.literal("demo_lifecycle"),
    weeklyCapXlm: z.number().min(5).max(500).default(50),
    fundXlm: z.number().min(10).max(1000).default(100),
    spendXlm: z.number().min(1).max(500).default(20),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const body = postSchema.parse(await req.json());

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
