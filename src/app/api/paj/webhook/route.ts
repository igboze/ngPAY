import { NextRequest, NextResponse } from "next/server";
import { verifyPajWebhookSignature } from "@/lib/orbit-service";
import { getAgentStore } from "@/lib/agent-store";

export const dynamic = "force-dynamic";

/**
 * Paj Cash v2 Webhook Receiver (`rampWebhookURL` / `paymentWebhookURL`).
 * Verifies HMAC-SHA256 signature (`X-PAJ-Timestamp` + `X-PAJ-Signature: v1=...`)
 * using `PAJ_WEBHOOK_SECRET` and deduplicates deliveries via `AGENT_STORE`.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const verification = verifyPajWebhookSignature({
    rawBody,
    timestampHeader: req.headers.get("x-paj-timestamp"),
    signatureHeader: req.headers.get("x-paj-signature"),
  });

  if (!verification.ok) {
    const isUnconfigured = verification.reason?.includes("not configured");
    return NextResponse.json(
      { ok: false, error: verification.reason || "Invalid webhook signature" },
      { status: isUnconfigured ? 503 : 401 }
    );
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const orderId = String(payload.id || payload.transactionId || "unknown");
  const status = String(payload.status || "RECEIVED");
  const dedupeKey = `paj-wh:${orderId}:${status}`;

  const store = getAgentStore();
  const firstSeen = await store.claimProof(dedupeKey, 7 * 24 * 3600);

  return NextResponse.json({
    ok: true,
    orderId,
    status,
    duplicate: !firstSeen,
  });
}
