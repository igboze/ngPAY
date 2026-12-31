import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceRateLimit,
  envLimit,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";
import type { KvLike } from "@/lib/agent-store";

/**
 * Freelancer pilot signup.
 *
 * Storage: the same Cloudflare KV binding the agent payments use
 * (`AGENT_STORE`, resolved exactly like src/lib/agent-store.ts resolves it),
 * under `pilot:<createdAt>:<id>` plus a `pilot-email:<sha256(email)>`
 * dedupe pointer. If the binding is absent this route is honestly
 * unconfigured: GET reports `configured: false` and POST returns 503
 * without pretending anything was stored — there is no in-process fallback
 * for people's contact details, because a signup that vanishes on restart
 * is worse than a clear "not open yet".
 *
 * Env: PILOT_RATE_LIMIT_PER_MINUTE (per-IP, default 5), PILOT_GLOBAL_RATE_LIMIT_PER_MINUTE (default 30). Global DO/KV limiter, fail-closed (bug M1).
 * Records are contact details for the pilot only; no payment data, no keys.
 */

export const dynamic = "force-dynamic";

const pilotSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address.")
    .max(254),
  country: z.string().trim().min(2, "Enter your country.").max(60),
  primaryWork: z.enum([
    "design",
    "development",
    "writing",
    "marketing",
    "video_media",
    "other",
  ]),
  paidTodayVia: z.enum([
    "bank_transfer",
    "paypal_payoneer_wise",
    "crypto",
    "employer_platform",
    "other",
  ]),
  monthlyIncomeBand: z
    .enum(["under_500", "500_2000", "2000_5000", "over_5000", "prefer_not_to_say"])
    .optional(),
  note: z.string().trim().max(500).optional(),
  consent: z.literal(true, {
    errorMap: () => ({
      message: "Please confirm we may contact you about the pilot.",
    }),
  }),
  // Honeypot: real users never fill this; bots that do get a quiet refusal.
  website: z.string().max(0).optional(),
});

export type PilotSignup = z.infer<typeof pilotSchema>;

/** Same binding resolution as agent-store.ts (global / __env / env). */
function resolveKvBinding(): KvLike | null {
  const g = globalThis as Record<string, unknown>;
  const candidates: unknown[] = [
    g.AGENT_STORE,
    (g.__env as Record<string, unknown> | undefined)?.AGENT_STORE,
    (g.env as Record<string, unknown> | undefined)?.AGENT_STORE,
  ];
  for (const c of candidates) {
    if (
      c &&
      typeof c === "object" &&
      typeof (c as KvLike).get === "function" &&
      typeof (c as KvLike).put === "function"
    ) {
      return c as KvLike;
    }
  }
  return null;
}

const unconfiguredBody = {
  ok: false,
  stored: false,
  configured: false,
  code: "PILOT_NOT_CONFIGURED",
  error: "Pilot signup storage isn't configured on this deployment yet.",
  nextStep:
    "Nothing was saved. Operator: bind the AGENT_STORE KV namespace (docs/x402-mcp.md) and redeploy, then signup opens here.",
};

/** Whether signup can actually store records on this deployment. */
export async function GET() {
  const configured = resolveKvBinding() !== null;
  return NextResponse.json({
    ok: true,
    configured,
    storage: configured ? "cloudflare_kv:AGENT_STORE" : "unconfigured",
    note: configured
      ? "Signups are stored in the AGENT_STORE KV namespace."
      : "AGENT_STORE KV binding absent — POST will refuse rather than lose your signup.",
  });
}

export async function POST(req: NextRequest) {
  // Global limiter (bug M1), fail-closed: signup writes contact details
  // to KV, so an unthrottled flood is a storage/abuse problem.
  const hostname = requestHostname(req);
  let limited = await enforceRateLimit({
    scope: "pilot",
    key: requestClientKey(req),
    limit: envLimit("PILOT_RATE_LIMIT_PER_MINUTE", 5),
    fail: "closed",
    hostname,
  });
  if (limited.allowed) {
    limited = await enforceRateLimit({
      scope: "pilot-global",
      key: "global",
      limit: envLimit("PILOT_GLOBAL_RATE_LIMIT_PER_MINUTE", 30),
      fail: "closed",
      hostname,
    });
  }
  const refusal = rateLimitRefusal(limited, {
    ok: false,
    stored: false,
    code: limited.status === 503 ? "RATE_LIMITER_UNAVAILABLE" : "RATE_LIMITED",
    error:
      limited.status === 503
        ? "Signup is briefly unavailable while we check request limits."
        : "Too many signup attempts from here in the last minute.",
    nextStep: `Wait ${limited.retryAfterSeconds}s and try again. Nothing was saved.`,
  });
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        stored: false,
        code: "INVALID_JSON",
        error: "That signup didn't come through in a readable form.",
        nextStep: "Fill the form in again and resubmit.",
      },
      { status: 400 }
    );
  }

  const parsed = pilotSchema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return NextResponse.json(
      {
        ok: false,
        stored: false,
        code: "VALIDATION_FAILED",
        error: "A few fields need fixing before we can save your signup.",
        nextStep: "Check the highlighted fields and resubmit.",
        fieldErrors,
      },
      { status: 400 }
    );
  }

  const kv = resolveKvBinding();
  if (!kv) {
    return NextResponse.json(unconfiguredBody, { status: 503 });
  }

  const signup = parsed.data;
  const emailKey = `pilot-email:${createHash("sha256")
    .update(signup.email)
    .digest("hex")}`;

  try {
    const existing = await kv.get(emailKey);
    if (existing) {
      return NextResponse.json({
        ok: true,
        stored: true,
        alreadyRegistered: true,
        message:
          "You're already on the pilot list with this email — no need to sign up twice.",
      });
    }

    const createdAt = new Date().toISOString();
    const id =
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const recordKey = `pilot:${createdAt}:${id}`;
    const { website: _honeypot, ...record } = signup;
    await kv.put(
      recordKey,
      JSON.stringify({ ...record, id, createdAt, source: "web-pilot" })
    );
    await kv.put(emailKey, recordKey);

    return NextResponse.json(
      {
        ok: true,
        stored: true,
        alreadyRegistered: false,
        message:
          "You're on the pilot list. We'll email you when your cohort opens — the pilot starts on Stellar Testnet, so no real funds are involved until a mainnet corridor is live.",
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        stored: false,
        code: "PILOT_STORE_FAILED",
        error: "We couldn't save your signup just now.",
        nextStep: "Nothing was stored. Wait a moment and try again.",
      },
      { status: 502 }
    );
  }
}
