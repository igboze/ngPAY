import crypto from "node:crypto";
import {
  Chain,
  Currency,
  Environment,
  createOfframpOrder,
  createOnrampOrder,
  getAllRate,
  getBanks,
  initializeSDK,
  initiate,
  resolveBankAccount,
  verify,
  type Bank,
  type OfframpOrder,
  type OnrampOrder,
} from "paj_ramp";
import { SOLANA_USDC_MINT } from "./solana";

let initializedEnv: Environment | null = null;

export function getPajApiKey(): string {
  return (process.env.PAJ_API_KEY || "").trim();
}

export function isPajConfigured(): boolean {
  return getPajApiKey().length > 0;
}

export function getPajEnvironment(): Environment {
  const raw = (process.env.PAJ_ENV || "production").trim().toLowerCase();
  if (raw === "staging") return Environment.Staging;
  if (raw === "local") return Environment.Local;
  return Environment.Production;
}

export function ensurePajSdkInitialized(): Environment {
  const env = getPajEnvironment();
  if (initializedEnv !== env) {
    initializeSDK(env);
    initializedEnv = env;
  }
  return env;
}

export async function getPajLiveRates(): Promise<{
  onRampRate: number;
  offRampRate: number;
  source: "paj_live" | "reference";
}> {
  ensurePajSdkInitialized();
  try {
    const res = await getAllRate();
    const onRate = Number(res?.onRampRate?.rate);
    const offRate = Number(res?.offRampRate?.rate);
    if (onRate > 500 && offRate > 500) {
      return { onRampRate: onRate, offRampRate: offRate, source: "paj_live" };
    }
  } catch {
    // Fallback if PAJ public rate endpoint is briefly unreachable
  }
  return { onRampRate: 1580, offRampRate: 1555, source: "reference" };
}

export async function initiatePajOtp(identifier: string) {
  ensurePajSdkInitialized();
  const apiKey = getPajApiKey();
  if (!apiKey) {
    throw new Error(
      "PAJ_API_KEY is not configured. Add your PAJ Cash production API key to .env."
    );
  }
  return initiate(identifier, apiKey);
}

export async function verifyPajOtp(identifier: string, otp: string) {
  ensurePajSdkInitialized();
  const apiKey = getPajApiKey();
  if (!apiKey) {
    throw new Error("PAJ_API_KEY is not configured in .env.");
  }
  return verify(
    identifier,
    otp,
    {
      uuid: crypto.randomUUID(),
      device: "ngPAY Web Server",
      os: "Web",
      browser: "ngPAY",
    },
    apiKey
  );
}

export const FALLBACK_NG_BANKS: Array<{ id: string; code: string; name: string }> = [
  { id: "gtbank", code: "058", name: "Guaranty Trust Bank (GTBank)" },
  { id: "opay", code: "999992", name: "OPay Digital Services" },
  { id: "kuda", code: "50211", name: "Kuda Microfinance Bank" },
  { id: "palmpay", code: "999991", name: "PalmPay" },
  { id: "access", code: "044", name: "Access Bank" },
  { id: "zenith", code: "057", name: "Zenith Bank" },
  { id: "uba", code: "033", name: "United Bank for Africa (UBA)" },
  { id: "firstbank", code: "011", name: "First Bank of Nigeria" },
  { id: "moniepoint", code: "50515", name: "Moniepoint MFB" },
  { id: "wema", code: "035", name: "Wema Bank (ALAT)" },
];

export async function listPajBanks(sessionToken?: string | null): Promise<{
  banks: Array<{ id: string; code: string; name: string; logo?: string }>;
  live: boolean;
}> {
  ensurePajSdkInitialized();
  if (!sessionToken) {
    return { banks: FALLBACK_NG_BANKS, live: false };
  }
  try {
    const banks: Bank[] = await getBanks(sessionToken);
    if (Array.isArray(banks) && banks.length > 0) {
      return {
        banks: banks.map((b) => ({
          id: b.id,
          code: b.code,
          name: b.name,
          logo: b.logo,
        })),
        live: true,
      };
    }
  } catch {
    // Fallback to standard NG banks if session expired
  }
  return { banks: FALLBACK_NG_BANKS, live: false };
}

export async function resolvePajBankAccount(
  sessionToken: string,
  bankId: string,
  accountNumber: string
) {
  ensurePajSdkInitialized();
  return resolveBankAccount(sessionToken, bankId, accountNumber);
}

export async function createPajOnramp(params: {
  fiatAmount: number;
  recipientSolanaAddress: string;
  webhookURL: string;
  sessionToken: string;
}): Promise<OnrampOrder> {
  ensurePajSdkInitialized();
  return createOnrampOrder(
    {
      fiatAmount: params.fiatAmount,
      currency: Currency.NGN,
      recipient: params.recipientSolanaAddress,
      mint: SOLANA_USDC_MINT,
      chain: Chain.SOLANA,
      webhookURL: params.webhookURL,
    },
    params.sessionToken
  );
}

export async function createPajOfframp(params: {
  bankId: string;
  accountNumber: string;
  amountUsdc: number;
  description?: string;
  webhookURL: string;
  sessionToken: string;
}): Promise<OfframpOrder> {
  ensurePajSdkInitialized();
  return createOfframpOrder(
    {
      bank: params.bankId,
      accountNumber: params.accountNumber,
      currency: Currency.NGN,
      amount: params.amountUsdc,
      mint: SOLANA_USDC_MINT,
      chain: Chain.SOLANA,
      description: params.description || "ngPAY Solana USDC Payout",
      webhookURL: params.webhookURL,
    },
    params.sessionToken
  );
}
