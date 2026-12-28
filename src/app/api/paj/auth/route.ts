import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { initiatePajOtp, isPajConfigured, verifyPajOtp } from "@/lib/paj";
import { isVibedLiveMode } from "@/lib/vibed";

const authSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("initiate"),
    identifier: z.string().min(5),
  }),
  z.object({
    action: z.literal("verify"),
    identifier: z.string().min(5),
    otp: z.string().min(4).max(10),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Sign in to link PAJ Cash." } },
        { status: 401 }
      );
    }

    const body = authSchema.parse(await req.json());

    if (!isPajConfigured()) {
      if (!isVibedLiveMode()) {
        if (body.action === "initiate") {
          return NextResponse.json({
            ok: true,
            simulated: true,
            message:
              "PAJ_API_KEY not yet set — Local Demo OTP ready! Enter any 4-6 digits (e.g. 123456) to preview PAJ flows.",
          });
        }
        await prisma.user.update({
          where: { id: user.id },
          data: {
            pajIdentifier: body.identifier,
            pajSessionToken: encryptSecret("paj_demo_session_token"),
          },
        });
        return NextResponse.json({
          ok: true,
          simulated: true,
          message: "PAJ Demo session activated (add PAJ_API_KEY in .env for direct production).",
        });
      }

      return NextResponse.json(
        {
          error: {
            code: "PAJ_KEY_MISSING",
            message: "PAJ_API_KEY is not configured in .env.",
          },
        },
        { status: 503 }
      );
    }

    if (body.action === "initiate") {
      const res = await initiatePajOtp(body.identifier);
      return NextResponse.json({
        ok: true,
        result: res,
        message: `OTP sent to ${body.identifier} via PAJ Cash Production.`,
      });
    }

    const verified = await verifyPajOtp(body.identifier, body.otp);
    if (!verified?.token) {
      return NextResponse.json(
        { error: { code: "VERIFY_FAILED", message: "PAJ did not return a session token." } },
        { status: 400 }
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        pajIdentifier: body.identifier,
        pajSessionToken: encryptSecret(verified.token),
      },
    });

    return NextResponse.json({
      ok: true,
      expiresAt: verified.expiresAt,
      message: "PAJ Cash Production session verified!",
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: {
          code: "PAJ_AUTH_ERROR",
          message: err instanceof Error ? err.message : "PAJ verification failed",
        },
      },
      { status: 400 }
    );
  }
}
