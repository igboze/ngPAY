import { NextRequest, NextResponse } from "next/server";
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { z } from "zod";
import {
  addressScVal,
  bytesScVal,
  i128ScVal,
  linkModeScVal,
  prepareContractCallXdr,
  submitSignedTransactionXdr,
  u32ScVal,
  u64ScVal,
} from "@/lib/soroban-client";
import { muxedContractToScVal } from "@/lib/muxed";
import { hexToBytes, parsePqFreezeMessage } from "@/lib/pq";
import { STELLAR_CONFIG } from "@/lib/stellar-config";
import { toStroops } from "@/lib/format";
import { serializeBigInts } from "@/lib/orbit-service";
import { humanizeError } from "@/lib/human-errors";
import {
  enforceRateLimit,
  envLimit,
  rateLimitRefusal,
  requestClientKey,
  requestHostname,
} from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const prepareSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("router_register_link"),
    sourcePublicKey: z.string().startsWith("G"),
    mode: z.enum(["PayForMe", "FreelancerInvoice", "GroupPool"]),
    title: z.string().min(2).max(60),
    // Link settlement asset. USDC links are what x402 agent payments can
    // sweep (facilitator settles USDC); XLM links suit deposit_muxed.
    asset: z.enum(["XLM", "USDC"]).default("XLM"),
    targetXlm: z.number().positive().max(1_000_000),
    // Target in link-asset units; defaults to targetXlm for legacy callers.
    targetAmount: z.number().positive().max(1_000_000).optional(),
    splitWalletBps: z.number().min(0).max(10_000),
    splitYieldBps: z.number().min(0).max(10_000),
    splitSpendBps: z.number().min(0).max(10_000),
    yieldVault: z.string().startsWith("G"),
    spendSink: z.string().startsWith("G"),
  }),
  z.object({
    operation: z.literal("router_deposit_muxed"),
    sourcePublicKey: z.string().startsWith("G"),
    linkId: z.union([z.string(), z.number()]),
    asset: z.enum(["XLM", "USDC"]).default("XLM"),
    amountXlm: z.number().positive().max(100_000),
  }),
  z.object({
    operation: z.literal("vault_create_allowance"),
    sourcePublicKey: z.string().startsWith("G"),
    beneficiary: z.string().startsWith("G"),
    periodSecs: z.number().int().min(60).default(7 * 86_400),
    maxPerPeriodXlm: z.number().positive(),
    initialFundXlm: z.number().min(0),
    merchantAllowlist: z.array(z.string().startsWith("G")).default([]),
  }),
  z.object({
    // Change cap/period/allowlist of an existing allowance without
    // resetting spent/frozen/balance. Needs the redeployed vault
    // contract (update_allowance); against the current deployment the
    // prepare simulation fails and no transaction is produced.
    operation: z.literal("vault_update_allowance"),
    sourcePublicKey: z.string().startsWith("G"),
    beneficiary: z.string().startsWith("G"),
    periodSecs: z.number().int().min(60).default(7 * 86_400),
    maxPerPeriodXlm: z.number().positive(),
    merchantAllowlist: z.array(z.string().startsWith("G")).default([]),
  }),
  z.object({
    operation: z.literal("vault_topup_allowance"),
    sourcePublicKey: z.string().startsWith("G"),
    beneficiary: z.string().startsWith("G"),
    amountXlm: z.number().positive(),
  }),
  z.object({
    operation: z.literal("vault_spend_allowance"),
    sourcePublicKey: z.string().startsWith("G"),
    sponsor: z.string().startsWith("G"),
    merchant: z.string().startsWith("G"),
    amountXlm: z.number().positive(),
  }),
  z.object({
    operation: z.literal("vault_set_frozen"),
    sourcePublicKey: z.string().startsWith("G"),
    beneficiary: z.string().startsWith("G"),
    frozen: z.boolean(),
  }),
  z.object({
    operation: z.literal("vault_withdraw_unspent"),
    sourcePublicKey: z.string().startsWith("G"),
    beneficiary: z.string().startsWith("G"),
    amountXlm: z.number().positive(),
  }),
  z.object({
    operation: z.literal("vault_set_pq_guardian"),
    sourcePublicKey: z.string().startsWith("G"),
    mlDsa65PubkeyHex: z.string().min(3904),
  }),
  z.object({
    operation: z.literal("vault_pq_emergency_freeze"),
    sourcePublicKey: z.string().startsWith("G"),
    sponsor: z.string().startsWith("G"),
    beneficiary: z.string().startsWith("G"),
    messageHex: z.string().min(2),
    signatureHex: z.string().min(6618),
  }),
]);

const requestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("prepare"),
    params: prepareSchema,
  }),
  z.object({
    action: z.literal("submit"),
    signedXdr: z.string().min(20),
  }),
]);

/** Destinations without a USDC trustline can never receive a USDC split. */
async function missingUsdcTrustlines(addresses: string[]): Promise<string[]> {
  const missing: string[] = [];
  for (const a of [...new Set(addresses)]) {
    try {
      const res = await fetch(`${STELLAR_CONFIG.horizonUrl}/accounts/${a}`);
      if (!res.ok) { missing.push(a); continue; }
      const data = (await res.json()) as { balances?: Array<Record<string, string>> };
      const ok = (data.balances || []).some(
        (b) => b.asset_code === "USDC" && b.asset_issuer === STELLAR_CONFIG.assets.usdcIssuer
      );
      if (!ok) missing.push(a);
    } catch { missing.push(a); }
  }
  return missing;
}

export async function POST(req: NextRequest) {
  // User-signed tx prepare/submit: bound RPC abuse globally, but
  // degrade open — a limiter outage must not block a signed payment.
  const rl = await enforceRateLimit({
    scope: "tx",
    key: requestClientKey(req),
    limit: envLimit("TX_RATE_LIMIT_PER_MINUTE", 60),
    fail: "open",
    hostname: requestHostname(req),
  });
  const refusal = rateLimitRefusal(rl);
  if (refusal) return refusal;
  let operation = "";
  try {
    const body = requestSchema.parse(await req.json());
    if (body.action === "prepare") operation = body.params.operation;

    if (body.action === "submit") {
      const result = await submitSignedTransactionXdr(body.signedXdr);
      return NextResponse.json({
        ok: true,
        ...result,
        returnValue: serializeBigInts(result.returnValue),
      });
    }

    const p = body.params;
    const routerId = STELLAR_CONFIG.contracts.router;
    const vaultId = STELLAR_CONFIG.contracts.policyVault;
    const xlmSac = STELLAR_CONFIG.assets.xlmSac;

    switch (p.operation) {
      case "router_register_link": {
        if (p.splitWalletBps + p.splitYieldBps + p.splitSpendBps !== 10_000) {
          return NextResponse.json(
            { error: "Split basis points must sum to 10,000 (100%)." },
            { status: 400 }
          );
        }
        if (p.asset === "USDC") {
          const missing = await missingUsdcTrustlines([
            p.sourcePublicKey, p.yieldVault, p.spendSink,
          ]);
          if (missing.length > 0) {
            return NextResponse.json(
              {
                error: `USDC link destinations need a USDC trustline first. Missing: ${missing.join(", ")}. Add a USDC trustline in each wallet, then create the link again — otherwise the split cannot execute.`,
                code: "usdc_trustline_missing",
                missing,
              },
              { status: 400 }
            );
          }
        }
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: routerId,
          method: "register_link",
          args: [
            addressScVal(p.sourcePublicKey),
            linkModeScVal(p.mode),
            nativeToScVal(p.title, { type: "string" }),
            addressScVal(p.asset === "USDC" ? STELLAR_CONFIG.assets.usdcSac : xlmSac),
            i128ScVal(toStroops(p.targetAmount ?? p.targetXlm)),
            u32ScVal(p.splitWalletBps),
            u32ScVal(p.splitYieldBps),
            u32ScVal(p.splitSpendBps),
            addressScVal(p.yieldVault),
            addressScVal(p.spendSink),
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "router_deposit_muxed": {
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: routerId,
          method: "deposit_muxed",
          args: [
            addressScVal(p.sourcePublicKey),
            muxedContractToScVal(routerId, p.linkId),
            addressScVal(p.asset === "USDC" ? STELLAR_CONFIG.assets.usdcSac : xlmSac),
            i128ScVal(toStroops(p.amountXlm)),
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_create_allowance": {
        const allowlistScVal = xdr.ScVal.scvVec(
          p.merchantAllowlist.map((m) => addressScVal(m))
        );
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "create_allowance",
          args: [
            addressScVal(p.sourcePublicKey),
            addressScVal(p.beneficiary),
            addressScVal(xlmSac),
            u64ScVal(p.periodSecs),
            i128ScVal(toStroops(p.maxPerPeriodXlm)),
            i128ScVal(toStroops(p.initialFundXlm)),
            allowlistScVal,
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_update_allowance": {
        const allowlistScVal = xdr.ScVal.scvVec(
          p.merchantAllowlist.map((m) => addressScVal(m))
        );
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "update_allowance",
          args: [
            addressScVal(p.sourcePublicKey),
            addressScVal(p.beneficiary),
            u64ScVal(p.periodSecs),
            i128ScVal(toStroops(p.maxPerPeriodXlm)),
            allowlistScVal,
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_topup_allowance": {
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "topup_allowance",
          args: [
            addressScVal(p.sourcePublicKey),
            addressScVal(p.beneficiary),
            i128ScVal(toStroops(p.amountXlm)),
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_spend_allowance": {
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "spend_allowance",
          args: [
            addressScVal(p.sourcePublicKey),
            addressScVal(p.sponsor),
            addressScVal(p.merchant),
            i128ScVal(toStroops(p.amountXlm)),
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_set_frozen": {
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "set_frozen",
          args: [
            addressScVal(p.sourcePublicKey),
            addressScVal(p.beneficiary),
            nativeToScVal(p.frozen, { type: "bool" }),
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_withdraw_unspent": {
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "withdraw_unspent",
          args: [
            addressScVal(p.sourcePublicKey),
            addressScVal(p.beneficiary),
            i128ScVal(toStroops(p.amountXlm)),
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_set_pq_guardian": {
        const pubBytes = hexToBytes(p.mlDsa65PubkeyHex);
        if (pubBytes.length !== 1952) {
          return NextResponse.json(
            { error: `Expected 1952-byte ML-DSA-65 pubkey, got ${pubBytes.length}` },
            { status: 400 }
          );
        }
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "set_pq_guardian",
          args: [addressScVal(p.sourcePublicKey), bytesScVal(pubBytes)],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }

      case "vault_pq_emergency_freeze": {
        const msgBytes = hexToBytes(p.messageHex);
        const sigBytes = hexToBytes(p.signatureHex);
        if (sigBytes.length !== 3309) {
          return NextResponse.json(
            { error: `Expected 3309-byte ML-DSA-65 signature, got ${sigBytes.length}` },
            { status: 400 }
          );
        }
        // API-side binding, enforced today even though the currently
        // deployed contract does not parse the message: the signed bytes
        // must name this vault contract, this sponsor and this
        // beneficiary, with a fresh short expiry. Unbound legacy
        // messages and expired/far-future freezes are refused here;
        // single-use nonce consumption is enforced on-chain after the
        // vault contract redeploy (docs/threat-model.md §4).
        try {
          parsePqFreezeMessage(new TextDecoder().decode(msgBytes), {
            contractId: vaultId,
            sponsor: p.sponsor,
            beneficiary: p.beneficiary,
          });
        } catch (err) {
          return NextResponse.json(
            {
              code: "FREEZE_NOT_ACCEPTED",
              error:
                err instanceof Error
                  ? err.message
                  : "Freeze message is not valid for this allowance.",
              nextStep:
                "Sign a fresh emergency freeze for this allowance and submit it promptly.",
            },
            { status: 400 }
          );
        }
        const prepared = await prepareContractCallXdr({
          sourcePublicKey: p.sourcePublicKey,
          contractId: vaultId,
          method: "pq_emergency_freeze",
          args: [
            addressScVal(p.sponsor),
            addressScVal(p.beneficiary),
            bytesScVal(msgBytes),
            bytesScVal(sigBytes),
          ],
        });
        return NextResponse.json({ ok: true, ...prepared });
      }
    }
  } catch (err) {
    const human = humanizeError(err, {
      surface: operation.startsWith("vault_") ? "vault" : "generic",
    });
    return NextResponse.json(
      { code: human.code, error: human.message, nextStep: human.nextStep },
      { status: 400 }
    );
  }
}
