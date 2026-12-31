"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ShieldCheck,
  Lock,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Search,
  KeyRound,
  Snowflake,
  Wallet,
  Play,
  Sparkles,
  ChevronDown,
  Copy,
  Check,
  HelpCircle,
  AlertTriangle,
  Download,
} from "lucide-react";
import { ConfirmActionModal } from "@/components/ConfirmActionModal";
import {
  formatFiatFirstFromXlm,
  fromStroops,
  shortenStellar,
} from "@/lib/format";
import { humanizeError, type HumanError } from "@/lib/human-errors";
import {
  STELLAR_CONFIG,
  stellarExpertTxUrl,
  validateStellarAddress,
} from "@/lib/stellar-config";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";
import { useCurrency } from "@/components/CurrencyProvider";

interface AllowancePolicy {
  sponsor: string;
  beneficiary: string;
  period_secs: string | number;
  max_per_period: string;
  window_spent: string;
  total_spent: string;
  balance: string;
  frozen: boolean;
  merchant_allowlist: string[];
}

interface VaultDemoResult {
  accounts: {
    sponsor: string;
    beneficiary: string;
    merchant: string;
  };
  pqProof: {
    algorithm: string;
    context: string;
    publicKeyBytes: number;
    signatureBytes: number;
  };
  txs: {
    createAllowance: { hash: string; explorerUrl: string };
    spendAllowance: { hash: string; explorerUrl: string };
    setPqGuardian: { hash: string; explorerUrl: string };
    pqEmergencyFreeze: { hash: string; explorerUrl: string };
  };
}

const EXAMPLE_SPONSOR =
  "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ";
const EXAMPLE_BENEFICIARY =
  "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT";
const EXAMPLE_MERCHANT =
  "GAJFGWSRXR7AWFHL4RLK5SI2OR7PSD4SGGC5GRMFGLQNVLL3XXJCETC4";

export default function VaultPage() {
  const { publicKey, canSign, openWalletModal, executeContractCall } =
    useStellarWallet();
  const { haptic } = useTelegram();
  const {
    currency,
    setCurrency,
    ngnPerUsd,
    xlmUsd,
    fiatToXlm,
    formatPrimaryFiat,
    formatSecondaryFiat,
  } = useCurrency();

  const [events, setEvents] = useState<
    Array<{
      id: string;
      ledger: number;
      txHash: string;
      topics: unknown[];
      value?: Record<string, unknown> | null;
    }>
  >([]);
  const [loadingEvents, setLoadingEvents] = useState(true);

  // No pre-filled demo addresses — empty by default until user enters or clicks "Load example"
  const [lookupSponsor, setLookupSponsor] = useState("");
  const [lookupBeneficiary, setLookupBeneficiary] = useState("");
  const [policy, setPolicy] = useState<AllowancePolicy | null>(null);
  const [policyChecked, setPolicyChecked] = useState(false);
  const [policyStatus, setPolicyStatus] = useState<string | null>(null);
  const [pqFreezeNonce, setPqFreezeNonce] = useState<number | null>(null);
  const [hasPqGuardian, setHasPqGuardian] = useState(false);

  const [modeTab, setModeTab] = useState<"budget" | "walkthrough">("budget");
  const [beneficiaryInput, setBeneficiaryInput] = useState("");
  const [merchantInput, setMerchantInput] = useState("");
  const [fundFiat, setFundFiat] = useState("");
  const [weeklyCapFiat, setWeeklyCapFiat] = useState("");
  const [spendFiat, setSpendFiat] = useState("");

  const [pqKeys, setPqKeys] = useState<{
    publicKeyHex: string;
    secretKeyHex: string;
    publicKeyBytes: number;
  } | null>(null);

  const [confirmKind, setConfirmKind] = useState<
    "create" | "walkthrough" | "freeze" | "unfreeze" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<HumanError | null>(null);
  const [txNotice, setTxNotice] = useState<{
    label: string;
    hash: string;
    explorerUrl: string;
  } | null>(null);
  const [demoResult, setDemoResult] = useState<VaultDemoResult | null>(null);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [guardianConfirm, setGuardianConfirm] = useState(false);
  const [keyBackedUp, setKeyBackedUp] = useState(false);
  const errorRef = useRef<HTMLDivElement | null>(null);

  const loadVault = useCallback(async (sponsor = "", beneficiary = "") => {
    try {
      const qs = new URLSearchParams();
      if (sponsor.startsWith("G")) qs.set("sponsor", sponsor);
      if (beneficiary.startsWith("G")) qs.set("beneficiary", beneficiary);
      const res = await fetch(`/api/vault?${qs.toString()}`);
      const data = await res.json();
      if (data?.events) setEvents(data.events);
      if (sponsor && beneficiary) {
        setPolicy(data?.policy || null);
        setPolicyStatus(data?.policyStatus || null);
        setPqFreezeNonce(
          typeof data?.pqFreezeNonce === "number" ? data.pqFreezeNonce : null
        );
        setHasPqGuardian(Boolean(data?.hasPqGuardian));
        setPolicyChecked(true);
      }
    } catch {
      // ignore transient read error
    } finally {
      setLoadingEvents(false);
    }
  }, []);

  useEffect(() => {
    loadVault();
  }, [loadVault]);

  // My budgets: prefill the owner side from the connected wallet, and look
  // the budget up automatically once a recipient is also known.
  useEffect(() => {
    if (publicKey) {
      setLookupSponsor((prev) => prev || publicKey);
      const ben = lookupBeneficiary.trim() || beneficiaryInput.trim();
      if (ben.startsWith("G") && ben.length === 56) {
        setLookupBeneficiary(ben);
        loadVault(publicKey, ben);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicKey]);

  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error]);

  const copyAddr = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedAddr(key);
    haptic("light");
    setTimeout(() => setCopiedAddr(null), 1500);
  };

  const loadExampleBudgetForm = () => {
    setError(null);
    if (modeTab === "budget") {
      setBeneficiaryInput(EXAMPLE_BENEFICIARY);
      setMerchantInput(EXAMPLE_MERCHANT);
      setFundFiat(currency === "NGN" ? "20000" : "15");
      setWeeklyCapFiat(currency === "NGN" ? "10000" : "7");
    } else {
      setFundFiat(currency === "NGN" ? "15000" : "10");
      setWeeklyCapFiat(currency === "NGN" ? "7500" : "5");
      setSpendFiat(currency === "NGN" ? "3000" : "2");
    }
  };

  const loadExampleLookup = () => {
    setLookupSponsor(EXAMPLE_SPONSOR);
    setLookupBeneficiary(EXAMPLE_BENEFICIARY);
    loadVault(EXAMPLE_SPONSOR, EXAMPLE_BENEFICIARY);
  };

  const fundNum = Number(fundFiat);
  const capNum = Number(weeklyCapFiat);
  const spendNum = Number(spendFiat || (currency === "NGN" ? "3000" : "2"));

  const fundXlm =
    Number.isFinite(fundNum) && fundNum > 0
      ? Math.max(1, Number(fiatToXlm(fundNum, currency).toFixed(2)))
      : 0;
  const capXlm =
    Number.isFinite(capNum) && capNum > 0
      ? Math.max(1, Number(fiatToXlm(capNum, currency).toFixed(2)))
      : 0;
  const spendXlm =
    Number.isFinite(spendNum) && spendNum > 0
      ? Math.max(1, Number(fiatToXlm(spendNum, currency).toFixed(2)))
      : 10;

  const feeXlm = STELLAR_CONFIG.estimatedFeeXlm;
  const fundFmt = formatFiatFirstFromXlm(
    fundXlm,
    { ngnPerUsd, xlmUsd },
    currency,
  );
  const capFmt = formatFiatFirstFromXlm(
    capXlm,
    { ngnPerUsd, xlmUsd },
    currency,
  );
  const feeFmt = formatFiatFirstFromXlm(
    feeXlm,
    { ngnPerUsd, xlmUsd },
    currency,
  );
  const totalFmt = formatFiatFirstFromXlm(
    fundXlm + feeXlm,
    { ngnPerUsd, xlmUsd },
    currency,
  );

  const benValidation = beneficiaryInput.trim()
    ? validateStellarAddress(beneficiaryInput, "Their wallet address")
    : null;
  const merchValidation = merchantInput.trim()
    ? validateStellarAddress(merchantInput, "That shop's wallet address")
    : null;

  const handleRequestCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTxNotice(null);

    const benErr = validateStellarAddress(
      beneficiaryInput,
      "Their wallet address",
    );
    if (benErr) {
      setError({
        code: "INVALID_ADDRESS",
        message: benErr,
        nextStep:
          "Ask them to open ngPAY Orbit and copy their wallet address to you (it starts with G), or tap 'Fill in an example for me' to practise first.",
      });
      return;
    }
    if (merchValidation) {
      setError({
        code: "INVALID_ADDRESS",
        message: merchValidation,
        nextStep:
          "Check that shop address, or clear the box so they can spend anywhere.",
      });
      return;
    }
    if (fundXlm <= 0 || capXlm <= 0) {
      setError({
        code: "INVALID_AMOUNT",
        message: `Tell us two amounts in ${currency}: how much you are putting in, and the most they can spend each week.`,
        nextStep: "Both just need to be more than zero.",
      });
      return;
    }
    if (capNum > fundNum) {
      setError({
        code: "CAP_EXCEEDS_DEPOSIT",
        message:
          "They could spend more in one week than you put in altogether.",
        nextStep:
          "Lower the weekly amount, or put in more to start — otherwise the first week could empty it.",
      });
      return;
    }
    if (!canSign) {
      openWalletModal();
      return;
    }
    setConfirmKind("create");
  };

  const handleRequestWalkthrough = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDemoResult(null);
    if (fundXlm <= 0 || capXlm <= 0) {
      setError({
        code: "INVALID_AMOUNT",
        message:
          "Type some pretend amounts first, or tap 'Fill in an example for me'.",
        nextStep: "Both amounts just need to be more than zero.",
      });
      return;
    }
    if (capNum > fundNum) {
      setError({
        code: "CAP_EXCEEDS_DEPOSIT",
        message: "The weekly amount is bigger than what you put in.",
        nextStep: "Lower the weekly amount or raise the starting amount.",
      });
      return;
    }
    setConfirmKind("walkthrough");
  };

  const executeConfirmedAction = async () => {
    if (!confirmKind) return;
    setError(null);
    setTxNotice(null);
    setBusy(true);
    try {
      if (confirmKind === "create") {
        const res = await executeContractCall({
          operation: "vault_create_allowance",
          beneficiary: beneficiaryInput.trim(),
          periodSecs: 7 * 86_400,
          maxPerPeriodXlm: capXlm,
          initialFundXlm: fundXlm,
          merchantAllowlist: merchantInput.trim() ? [merchantInput.trim()] : [],
        });
        setTxNotice({
          label: `Allowance started with ${fundFmt.primaryFiat} (practice money). They can spend up to the weekly amount from now on.`,
          hash: res.hash,
          explorerUrl: res.explorerUrl,
        });
        if (publicKey) {
          setLookupSponsor(publicKey);
          setLookupBeneficiary(beneficiaryInput.trim());
          await loadVault(publicKey, beneficiaryInput.trim());
        }
      } else if (confirmKind === "walkthrough") {
        const res = await fetch("/api/vault", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "demo_lifecycle",
            // Practice-demo caps enforced server-side (100/200/50 XLM).
            weeklyCapXlm: Math.min(100, Math.max(1, capXlm)),
            fundXlm: Math.min(200, Math.max(1, fundXlm)),
            spendXlm: Math.min(50, Math.max(1, spendXlm)),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data?.error || "That practice run did not finish. Try again.",
          );
        }
        setDemoResult(data);
        setLookupSponsor(data.accounts.sponsor);
        setLookupBeneficiary(data.accounts.beneficiary);
        await loadVault(data.accounts.sponsor, data.accounts.beneficiary);
      } else if (
        (confirmKind === "freeze" || confirmKind === "unfreeze") &&
        policy
      ) {
        const frozen = confirmKind === "freeze";
        const res = await executeContractCall({
          operation: "vault_set_frozen",
          beneficiary: policy.beneficiary,
          frozen,
        });
        setTxNotice({
          label: frozen
            ? "Paused. They cannot spend from this allowance until you start it again."
            : "Running again — they can spend up to the weekly amount.",
          hash: res.hash,
          explorerUrl: res.explorerUrl,
        });
        await loadVault(policy.sponsor, policy.beneficiary);
      }
      setConfirmKind(null);
      haptic("success");
    } catch (err) {
      setConfirmKind(null);
      setError(humanizeError(err, { surface: "vault" }));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const downloadBackupKey = () => {
    if (!pqKeys) return;
    const lines = [
      "ngPAY Orbit — Spare pause key for your Family Allowance (practice mode)",
      "Keep this file private, like house keys. Anyone with it can pause your allowance.",
      "We cannot get this key back for you. If you lose this file, the spare pause button will not work after you reload the page.",
      "",
      `Public key (hex): ${pqKeys.publicKeyHex}`,
      `Secret key (hex): ${pqKeys.secretKeyHex}`,
    ].join("\n");
    const blob = new Blob([lines], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ngpay-orbit-backup-lock-key.txt";
    a.click();
    URL.revokeObjectURL(url);
    setKeyBackedUp(true);
  };

  const handleBindGuardian = async () => {
    setError(null);
    setTxNotice(null);
    setBusy(true);
    try {
      // Client-side keygen ONLY: the ML-DSA-65 secret is generated in this
      // browser, held in page memory, and never sent to the server. Only
      // the public key below is submitted (bound on-chain).
      const { generatePqGuardianKeypair } = await import("@/lib/pq");
      const kp = generatePqGuardianKeypair();
      const keys = {
        publicKeyHex: kp.publicKeyHex,
        secretKeyHex: kp.secretKeyHex,
        publicKeyBytes: kp.publicKeyBytes.length,
      };
      setPqKeys(keys);
      setKeyBackedUp(false);
      setGuardianConfirm(false);

      const tx = await executeContractCall({
        operation: "vault_set_pq_guardian",
        mlDsa65PubkeyHex: keys.publicKeyHex,
      });
      setTxNotice({
        label:
          "Your spare pause key is ready. Save it somewhere safe now — we cannot recover it for you.",
        hash: tx.hash,
        explorerUrl: tx.explorerUrl,
      });
      if (publicKey && (policy?.beneficiary || beneficiaryInput.trim())) {
        setLookupSponsor(publicKey);
        await loadVault(
          publicKey,
          policy?.beneficiary || beneficiaryInput.trim(),
        );
      }
      haptic("success");
    } catch (err) {
      setError(humanizeError(err, { surface: "vault" }));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleEmergencyFreeze = async () => {
    if (!pqKeys || !publicKey) return;
    const targetBen = policy?.beneficiary || beneficiaryInput.trim();
    const benErr = validateStellarAddress(targetBen, "Their wallet address");
    if (benErr) {
      setError({
        code: "INVALID_ADDRESS",
        message:
          "Whose allowance should we pause? Add their wallet address first.",
        nextStep: benErr,
      });
      return;
    }
    setError(null);
    setTxNotice(null);
    setBusy(true);
    try {
      // Client-side signing ONLY: secret stays in this browser; only the
      // freeze message + signature are submitted for on-chain verification.
      const { signPqEmergencyFreeze } = await import("@/lib/pq");
      // Bound, single-use, short-lived freeze: the signed message names
      // this vault contract, you and them, plus a one-time number and an
      // expiry — it cannot be replayed or used on another allowance.
      const lastNonce =
        policy && policy.sponsor === publicKey && policy.beneficiary === targetBen
          ? pqFreezeNonce
          : null;
      const signed = signPqEmergencyFreeze({
        secretKeyHex: pqKeys.secretKeyHex,
        contractId: STELLAR_CONFIG.contracts.policyVault,
        sponsor: publicKey,
        beneficiary: targetBen,
        reason: "emergency-lock",
        nonce: Math.max(Date.now(), (lastNonce ?? 0) + 1),
      });

      const tx = await executeContractCall({
        operation: "vault_pq_emergency_freeze",
        sponsor: publicKey,
        beneficiary: targetBen,
        messageHex: signed.messageHex,
        signatureHex: signed.signatureHex,
      });
      setTxNotice({
        label:
          "Paused with your spare key. They cannot spend until you start it again.",
        hash: tx.hash,
        explorerUrl: tx.explorerUrl,
      });
      await loadVault(publicKey, targetBen);
      haptic("success");
    } catch (err) {
      setError(humanizeError(err, { surface: "vault" }));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleLookupCheck = () => {
    setError(null);
    const spErr = validateStellarAddress(lookupSponsor, "Your wallet address");
    const benErr = validateStellarAddress(
      lookupBeneficiary,
      "Their wallet address",
    );
    if (spErr || benErr) {
      setError({
        code: "INVALID_ADDRESS",
        message:
          spErr ||
          benErr ||
          "We need both wallet addresses to find the allowance.",
        nextStep: "Or tap 'See an example' to look at a practice allowance.",
      });
      return;
    }
    loadVault(lookupSponsor.trim(), lookupBeneficiary.trim());
  };

  const maxCapXlm = policy ? fromStroops(policy.max_per_period) : 0;
  const winSpentXlm = policy ? fromStroops(policy.window_spent) : 0;
  const remBalXlm = policy ? fromStroops(policy.balance) : 0;
  const usedPct =
    maxCapXlm > 0 ? Math.min(100, (winSpentXlm / maxCapXlm) * 100) : 0;

  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <div className="mono-label text-[#34D399]">
          Family Allowance · Practice mode — no real money yet
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Give family money they can&apos;t overspend.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Put money aside for your child, parent or teammate, set the most they
          can spend each week, and pause it instantly if a phone is lost or
          plans change. No more &ldquo;the money finished in two days.&rdquo;
        </p>
        <ol className="flex flex-wrap gap-2 pt-1 text-xs font-semibold text-[#9FB3AA]">
          {[
            "1 · Who is it for?",
            "2 · How much, and the weekly most?",
            "3 · Check & start",
          ].map((step) => (
            <li
              key={step}
              className="px-3 py-1.5 rounded-full bg-[#0B1210] border border-white/[0.1] text-[#F3F7F5]"
            >
              {step}
            </li>
          ))}
        </ol>
      </div>

      {/* P0 #4: Upfront Wallet-Gate Signposting BEFORE the form */}
      {!canSign && modeTab === "budget" && (
        <div className="rounded-2xl bg-[#0B1210] border border-[#10B981]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm">
            <Wallet className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#F3F7F5]">
                One last thing before the allowance starts: connect your wallet
                — about 30 seconds.
              </strong>{" "}
              <span className="text-[#9FB3AA]">
                No wallet yet? Start free with practice money.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={openWalletModal}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Get started free
          </button>
        </div>
      )}

      {txNotice && (
        <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/35 px-4 py-3 text-xs text-[#34D399] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {txNotice.label}
          </span>
          <a
            href={txNotice.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[#38BDF8] hover:underline font-mono inline-flex items-center gap-1"
          >
            See proof ({shortenStellar(txNotice.hash, 5)})
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Primary Budget Setup Flow */}
        <div className="lg:col-span-7 min-w-0 glass-panel rounded-2xl p-4 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 bg-[#050908] p-1 rounded-xl border border-white/[0.08] flex-1">
              <button
                type="button"
                onClick={() => {
                  setModeTab("budget");
                  setError(null);
                }}
                className={`flex-1 min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  modeTab === "budget"
                    ? "bg-[#10B981] text-[#050908]"
                    : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                Set up an allowance
              </button>
              <button
                type="button"
                onClick={() => {
                  setModeTab("walkthrough");
                  setError(null);
                }}
                className={`flex-1 min-h-[40px] py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  modeTab === "walkthrough"
                    ? "bg-[#F59E0B] text-[#050908]"
                    : "text-[#9FB3AA] hover:text-[#F3F7F5]"
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                See how it works
              </button>
            </div>

            <button
              type="button"
              onClick={loadExampleBudgetForm}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#050908] hover:bg-white/[0.06] border border-white/[0.12] text-xs font-semibold text-[#34D399] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Fill in an example for me
            </button>
          </div>

          {modeTab === "budget" ? (
            <div className="space-y-6">
              <form onSubmit={handleRequestCreate} className="space-y-4">
                <h2 className="text-sm font-extrabold text-[#F3F7F5]">
                  Step 1 · Who is this allowance for?
                </h2>
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                      Their wallet address
                    </label>
                    <input
                      value={beneficiaryInput}
                      onChange={(e) => setBeneficiaryInput(e.target.value)}
                      required
                      placeholder="Paste their address (starts with G)"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50 outline-none focus:border-[#10B981]"
                    />
                    {benValidation ? (
                      <p className="text-xs text-[#F87171] mt-1">
                        {benValidation}
                      </p>
                    ) : (
                      <p className="text-xs text-[#9FB3AA] mt-1 leading-relaxed">
                        Ask them to open ngPAY Orbit (web or Telegram — same
                        account) and copy their wallet address to you. No wallet
                        yet? They can start free with practice money in about 30
                        seconds, then send you the address. It starts with G —
                        that is how you know you copied the right thing.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                      Only let them spend at one place? (optional)
                    </label>
                    <input
                      value={merchantInput}
                      onChange={(e) => setMerchantInput(e.target.value)}
                      placeholder="Leave blank = spend anywhere"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50 outline-none focus:border-[#10B981]"
                    />
                    {merchValidation ? (
                      <p className="text-xs text-[#F87171] mt-1">
                        {merchValidation}
                      </p>
                    ) : (
                      <p className="text-xs text-[#9FB3AA] mt-1 leading-relaxed">
                        Most people leave this blank. Add one shop or person
                        only if the money must go nowhere else.
                      </p>
                    )}
                  </div>
                </div>

                {/* Fiat-first deposit & weekly cap */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#9FB3AA]">
                      Step 2 · How much? ({currency})
                    </span>
                    <div className="inline-flex rounded-lg bg-[#050908] border border-white/[0.1] p-0.5 font-mono text-[11px]">
                      {(["USD", "NGN"] as const).map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          onClick={() => setCurrency(cur)}
                          className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                            currency === cur
                              ? "bg-[#10B981] text-[#050908]"
                              : "text-[#9FB3AA]"
                          }`}
                        >
                          {cur}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs text-[#9FB3AA] mb-1.5">
                        How much are you putting in altogether?
                      </label>
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-[#9FB3AA]">
                          {currency === "NGN" ? "₦" : "$"}
                        </span>
                        <input
                          type="number"
                          min={currency === "NGN" ? 200 : 0.5}
                          step="any"
                          value={fundFiat}
                          onChange={(e) => setFundFiat(e.target.value)}
                          placeholder={
                            currency === "NGN" ? "e.g. 20000" : "e.g. 15"
                          }
                          className="w-full min-h-[44px] pl-8 pr-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                        />
                      </div>
                      <div className="font-mono text-[11px] text-[#9FB3AA] mt-1">
                        {fundXlm > 0
                          ? `≈ ${fundFmt.secondaryFiat} · ${fundFmt.xlmText}`
                          : "We will show this in dollars and naira"}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-[#9FB3AA] mb-1.5">
                        Most they can spend each week
                      </label>
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-[#9FB3AA]">
                          {currency === "NGN" ? "₦" : "$"}
                        </span>
                        <input
                          type="number"
                          min={currency === "NGN" ? 200 : 0.5}
                          step="any"
                          value={weeklyCapFiat}
                          onChange={(e) => setWeeklyCapFiat(e.target.value)}
                          placeholder={
                            currency === "NGN" ? "e.g. 10000" : "e.g. 7"
                          }
                          className="w-full min-h-[44px] pl-8 pr-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                        />
                      </div>
                      <div className="font-mono text-[11px] text-[#9FB3AA] mt-1">
                        {capXlm > 0
                          ? `≈ ${capFmt.secondaryFiat} in any rolling 7 days`
                          : "Rolling 7 days — each spend frees up a week after it happens; unspent money stays put"}
                      </div>
                    </div>
                  </div>
                </div>

                {error && modeTab === "budget" && (
                  <div
                    ref={errorRef}
                    role="alert"
                    aria-live="polite"
                    className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-4 text-xs text-[#F87171] space-y-1"
                  >
                    <div className="flex items-start gap-2 font-bold">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error.message}</span>
                    </div>
                    <p className="text-[#F3F7F5]/85 pl-6">{error.nextStep}</p>
                  </div>
                )}

                {fundNum > 0 && capNum > 0 && capNum <= fundNum && (
                  <p
                    className="text-sm text-[#F3F7F5] leading-relaxed"
                    aria-live="polite"
                  >
                    In plain words: you put in{" "}
                    <strong className="font-mono">
                      {fundFmt.primaryFiat} ({fundFmt.secondaryFiat})
                    </strong>
                    , they can spend up to{" "}
                    <strong className="font-mono">
                      {capFmt.primaryFiat} ({capFmt.secondaryFiat})
                    </strong>{" "}
                    a week — about {Math.max(1, Math.floor(fundNum / capNum))}{" "}
                    week{Math.floor(fundNum / capNum) === 1 ? "" : "s"} of
                    allowance — and you can pause it instantly, any time.
                  </p>
                )}
                <button
                  disabled={busy}
                  type="submit"
                  className="w-full min-h-[48px] py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer transition"
                >
                  {busy
                    ? "Starting their allowance…"
                    : canSign
                      ? "Step 3 · Check & start allowance"
                      : "Get started & set up allowance"}
                </button>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">
                  How they spend it: from ngPAY Orbit on the web or Telegram
                  (same account, either way), up to the weekly amount — and only
                  at the one place you named, if you named one. Right now this
                  runs on practice money, so no real funds move yet. You can
                  pause it instantly below, whenever you need to.
                </p>
                {capNum > 0 && fundNum > 0 && capNum > fundNum && (
                  <p className="text-xs text-[#F59E0B]">
                    That weekly amount is more than you are putting in — lower
                    it, or put in more to start.
                  </p>
                )}
              </form>

              {/* Plain-English Backup Emergency Lock (protocol details tucked under Advanced) */}
              <div className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-sm text-[#F3F7F5] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#F59E0B]" />
                    Extra safety: a spare pause button
                  </div>
                  <span className="font-mono text-[11px] text-[#9FB3AA]">
                    OPTIONAL
                  </span>
                </div>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">
                  Make a spare key that can pause this allowance instantly —
                  even if your main wallet or phone is lost or stolen. Think of
                  it as a spare house key, kept somewhere safe.
                </p>
                <div className="rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/40 px-3.5 py-3 text-xs text-[#F3F7F5] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong className="text-[#F59E0B]">
                      Save this spare key somewhere safe.
                    </strong>{" "}
                    It is made on your device and we never see it — so{" "}
                    <strong>we cannot get it back for you</strong>. If you
                    reload this page without downloading or copying it, it is
                    gone. Download it right after you make it.
                  </div>
                </div>
                {guardianConfirm && !pqKeys && (
                  <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/40 p-3.5 text-xs space-y-2.5">
                    <p className="text-[#F3F7F5] leading-relaxed">
                      Make a new spare pause key? It replaces any old one, and
                      until you download or copy it, it exists only on this page
                      — reload and it is gone.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleBindGuardian}
                        className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#F59E0B] text-[#050908] font-bold cursor-pointer disabled:opacity-45"
                      >
                        Yes, make my spare key
                      </button>
                      <button
                        type="button"
                        onClick={() => setGuardianConfirm(false)}
                        className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#050908] border border-white/[0.12] text-[#F3F7F5] font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busy || !canSign}
                    onClick={() => setGuardianConfirm(true)}
                    className="min-h-[42px] py-2.5 px-3 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-[#F59E0B]/40 disabled:opacity-45 text-[#F59E0B] font-bold text-xs cursor-pointer"
                  >
                    1. Make my spare pause key
                  </button>
                  <button
                    type="button"
                    disabled={busy || !canSign || !pqKeys}
                    onClick={handleEmergencyFreeze}
                    className="min-h-[42px] py-2.5 px-3 rounded-xl bg-[#F87171]/15 hover:bg-[#F87171]/25 border border-[#F87171]/40 disabled:opacity-40 text-[#F87171] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    2. Pause everything now
                  </button>
                </div>
                {!canSign && (
                  <p className="text-xs text-[#9FB3AA]">
                    Get started above first — then you can make a spare key and
                    use it to pause everything.
                  </p>
                )}
                {canSign && !pqKeys && (
                  <p className="text-xs text-[#9FB3AA]">
                    &ldquo;Pause everything now&rdquo; works after step 1 makes
                    your spare key.
                  </p>
                )}
                {pqKeys && (
                  <div className="space-y-2.5">
                    <div className="font-mono text-xs text-[#34D399]">
                      Your spare pause key is ready — made on your device, never
                      sent to us.
                    </div>
                    {!keyBackedUp && (
                      <p className="text-xs text-[#F59E0B] font-semibold">
                        Not saved yet — download or copy it now. Reloading this
                        page loses it, and we cannot recover it.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={downloadBackupKey}
                        className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#F59E0B] text-[#050908] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download my spare key
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          copyAddr("pqsecret", pqKeys.secretKeyHex);
                          setKeyBackedUp(true);
                        }}
                        className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#0B1210] border border-white/[0.12] text-[#F3F7F5] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedAddr === "pqsecret" ? (
                          <Check className="w-3.5 h-3.5 text-[#10B981]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedAddr === "pqsecret"
                          ? "Copied — keep it somewhere safe"
                          : "Copy my spare key"}
                      </button>
                    </div>
                  </div>
                )}

                <details className="pt-2 border-t border-white/[0.06] group">
                  <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
                    <span className="mono-label">
                      Details for the curious — how the spare key works
                    </span>
                    <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-2 text-xs text-[#9FB3AA] leading-relaxed">
                    The spare key uses Stellar Protocol 30&apos;s built-in
                    post-quantum signature check (NIST FIPS 204 ML-DSA-65),
                    verified inside the allowance contract itself.{" "}
                    <strong className="text-[#F59E0B]">
                      The important part:
                    </strong>{" "}
                    the key is made and used only on your device — the secret
                    never leaves it, and it is lost on reload unless you saved
                    it. Before real money, keep it backed up or on a hardware
                    key.
                  </p>
                </details>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRequestWalkthrough} className="space-y-4">
              <p className="text-xs sm:text-sm text-[#9FB3AA] leading-relaxed">
                Watch a whole allowance story with practice money and zero
                setup: put money in, they spend some, you make a spare pause
                key, then pause it with that key. Four steps, all real on the
                practice network — just no real money.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#9FB3AA] mb-1">
                    Putting in ({currency})
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={fundFiat}
                    onChange={(e) => setFundFiat(e.target.value)}
                    placeholder={currency === "NGN" ? "15000" : "10"}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9FB3AA] mb-1">
                    Weekly most ({currency})
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={weeklyCapFiat}
                    onChange={(e) => setWeeklyCapFiat(e.target.value)}
                    placeholder={currency === "NGN" ? "7500" : "5"}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9FB3AA] mb-1">
                    They spend ({currency})
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={spendFiat}
                    onChange={(e) => setSpendFiat(e.target.value)}
                    placeholder={currency === "NGN" ? "3000" : "2"}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
              </div>

              {error && modeTab === "walkthrough" && (
                <div
                  ref={errorRef}
                  role="alert"
                  aria-live="polite"
                  className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 p-4 text-xs text-[#F87171] space-y-1"
                >
                  <div className="flex items-start gap-2 font-bold">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error.message}</span>
                  </div>
                  <p className="text-[#F3F7F5]/85 pl-6">{error.nextStep}</p>
                </div>
              )}
              <button
                disabled={busy}
                type="submit"
                className="w-full min-h-[48px] py-3.5 rounded-xl bg-[#F59E0B] hover:bg-[#F59E0B]/90 disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer"
              >
                {busy
                  ? "Running the 4 practice steps…"
                  : "Check & watch it work"}
              </button>

              {demoResult && (
                <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-3 text-xs">
                  <div className="flex items-center gap-2 font-bold text-[#34D399]">
                    <CheckCircle2 className="w-4 h-4" />
                    Done — all 4 steps worked. Tap any proof to check it
                    yourself.
                  </div>
                  <div className="space-y-1.5 font-mono text-xs">
                    {[
                      {
                        label: "1. Allowance started",
                        tx: demoResult.txs.createAllowance,
                      },
                      {
                        label: "2. They spent some of it",
                        tx: demoResult.txs.spendAllowance,
                      },
                      {
                        label: "3. Spare pause key made",
                        tx: demoResult.txs.setPqGuardian,
                      },
                      {
                        label: "4. Paused with the spare key",
                        tx: demoResult.txs.pqEmergencyFreeze,
                      },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-2 bg-[#050908] rounded-lg px-3 py-2"
                      >
                        <span className="text-[#F3F7F5]">{row.label}</span>
                        <a
                          href={row.tx.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#38BDF8] hover:underline inline-flex items-center gap-1 shrink-0"
                        >
                          {shortenStellar(row.tx.hash, 5)}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Right: Check an allowance + Recent Receipts */}
        <div className="lg:col-span-5 min-w-0 space-y-5">
          <div className="orbit-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                Check an allowance
              </h2>
              <button
                type="button"
                onClick={loadExampleLookup}
                className="text-xs font-semibold text-[#34D399] hover:underline cursor-pointer"
              >
                See an example
              </button>
            </div>

            {publicKey && (
              <p className="text-xs text-[#9FB3AA]">
                We filled in your wallet for you — add theirs to see the
                allowance.
              </p>
            )}
            <div className="space-y-2 text-xs">
              <input
                value={lookupSponsor}
                onChange={(e) => setLookupSponsor(e.target.value)}
                placeholder="Your wallet address (starts with G)"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
              />
              <div className="flex gap-2">
                <input
                  value={lookupBeneficiary}
                  onChange={(e) => setLookupBeneficiary(e.target.value)}
                  placeholder="Their wallet address (starts with G)"
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                />
                <button
                  type="button"
                  onClick={handleLookupCheck}
                  className="px-3.5 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] hover:bg-white/[0.06] text-[#F3F7F5] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  Show me
                </button>
              </div>
            </div>

            {policy ? (
              <div className="rounded-xl bg-[#050908]/85 border border-white/[0.08] p-4 space-y-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="mono-label text-[#9FB3AA]">
                      Left to spend
                    </div>
                    <div className="text-xl font-extrabold font-mono text-[#F3F7F5] mt-0.5">
                      {formatPrimaryFiat(remBalXlm)}
                    </div>
                    <div className="font-mono text-[11px] text-[#9FB3AA]">
                      {formatSecondaryFiat(remBalXlm)} · {remBalXlm.toFixed(2)}{" "}
                      XLM
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span
                      className={`px-2.5 py-0.5 rounded font-mono font-bold text-[11px] ${
                        policy.frozen
                          ? "bg-[#F87171]/20 text-[#F87171]"
                          : "bg-[#10B981]/20 text-[#34D399]"
                      }`}
                    >
                      {policy.frozen ? "Paused" : "Running"}
                    </span>
                    {hasPqGuardian && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#F59E0B]">
                        <Lock className="w-3 h-3" />
                        SPARE PAUSE KEY ON
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-1 font-mono text-xs text-[#9FB3AA]">
                    <span>
                      Spent in the last 7 days: {formatPrimaryFiat(winSpentXlm)} (
                      {winSpentXlm.toFixed(1)} XLM)
                    </span>
                    <span>
                      Weekly most: {formatPrimaryFiat(maxCapXlm)} (
                      {maxCapXlm.toFixed(1)} XLM)
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-[#0B1210] overflow-hidden border border-white/[0.06]">
                    <div
                      className="h-full bg-[#10B981]"
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9FB3AA]">
                  <span>
                    Can spend:{" "}
                    <strong className="text-[#F3F7F5]">
                      {policy.merchant_allowlist?.length
                        ? `only at ${policy.merchant_allowlist.length} approved place${policy.merchant_allowlist.length === 1 ? "" : "s"}`
                        : "anywhere"}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyAddr("ben", policy.beneficiary)}
                    className="font-mono text-[#34D399] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedAddr === "ben" ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copiedAddr === "ben" ? "Copied" : "Copy their address"}
                  </button>
                </div>

                {canSign && publicKey === policy.sponsor && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setConfirmKind(policy.frozen ? "unfreeze" : "freeze")
                    }
                    className="w-full min-h-[42px] py-2.5 rounded-xl bg-[#0B1210] border border-white/[0.12] hover:bg-white/[0.06] font-bold text-xs text-[#F3F7F5] cursor-pointer"
                  >
                    {policy.frozen ? "Start it again" : "Pause it instantly"}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#9FB3AA]">
                {policyChecked && policyStatus === "unavailable"
                  ? "We couldn't check that allowance just now — the practice network didn't answer. That doesn't mean it's gone; wait a moment and tap 'Show me' again."
                  : policyChecked
                  ? "No allowance found for those two addresses. Check both are copied in full — or set one up on the left; it takes a minute."
                  : "Add your address and theirs above to see an allowance — or tap 'See an example' to look at a practice one first."}
              </p>
            )}
          </div>

          <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="mono-label text-[#9FB3AA]">
              Recent allowance activity (practice mode)
            </div>
            {loadingEvents ? (
              <div className="space-y-2" aria-label="Loading recent activity">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-10 rounded-lg bg-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            ) : events.length === 0 ? (
              <p className="text-xs text-[#9FB3AA]">
                Nothing yet — activity will show up here once an allowance is
                used.
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto font-mono text-xs">
                {events.slice(0, 6).map((ev) => {
                  const hasAmt = ev.value && "amount" in ev.value;
                  const amtXlm = hasAmt
                    ? fromStroops(String(ev.value!.amount))
                    : 0;
                  return (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 bg-[#050908] rounded-lg px-3 py-2 border border-white/[0.06]"
                    >
                      <span className="text-[#F3F7F5] truncate">
                        {String(ev.topics?.[0] || "allowance activity").replace(
                          /_/g,
                          " ",
                        )}
                        {hasAmt
                          ? ` · ${formatPrimaryFiat(amtXlm)} (${amtXlm.toFixed(1)} XLM)`
                          : ""}
                      </span>
                      <a
                        href={stellarExpertTxUrl(ev.txHash)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#38BDF8] hover:underline inline-flex items-center gap-1 shrink-0"
                      >
                        {shortenStellar(ev.txHash, 5)}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Pre-Sign Confirmation Modal */}
      <ConfirmActionModal
        open={confirmKind !== null}
        title={
          confirmKind === "create"
            ? "Check before you start"
            : confirmKind === "walkthrough"
              ? "Check your practice run"
              : confirmKind === "freeze"
                ? "Pause this allowance?"
                : "Start this allowance again?"
        }
        subtitle="Check who it is for and the weekly amount — nothing happens until you say yes"
        recipientAddress={
          confirmKind === "create"
            ? beneficiaryInput.trim()
            : confirmKind === "freeze" || confirmKind === "unfreeze"
              ? policy?.beneficiary
              : undefined
        }
        recipientLabel={
          confirmKind === "create"
            ? `Allowance for ${shortenStellar(beneficiaryInput.trim(), 6)} — is that the right person?`
            : "Whose allowance this is"
        }
        amountFiat={
          confirmKind === "freeze" || confirmKind === "unfreeze"
            ? "$0.00 — you are only pausing/starting, no money moves"
            : `${fundFmt.primaryFiat} (${fundFmt.secondaryFiat})`
        }
        amountCrypto={
          confirmKind === "freeze" || confirmKind === "unfreeze"
            ? "0 XLM"
            : `≈ ${fundFmt.xlmText}`
        }
        feeFiat={feeFmt.primaryFiat}
        feeCrypto={feeFmt.xlmText}
        totalFiat={
          confirmKind === "freeze" || confirmKind === "unfreeze"
            ? `${feeFmt.primaryFiat} tiny network fee`
            : `${totalFmt.primaryFiat} (${totalFmt.secondaryFiat})`
        }
        totalCrypto={
          confirmKind === "freeze" || confirmKind === "unfreeze"
            ? feeFmt.xlmText
            : `≈ ${(fundXlm + feeXlm).toFixed(4)} XLM`
        }
        extraRows={
          confirmKind === "create" || confirmKind === "walkthrough"
            ? [
                {
                  label: "Most they can spend each week",
                  value: `${capFmt.primaryFiat} (${capFmt.secondaryFiat}) a week`,
                  subvalue: `≈ ${capFmt.xlmText}`,
                  mono: true,
                  accent: "emerald",
                },
                ...(confirmKind === "create" && merchantInput.trim()
                  ? [
                      {
                        label: "Can only spend at",
                        value: shortenStellar(merchantInput.trim(), 6),
                        mono: true,
                      },
                    ]
                  : []),
              ]
            : []
        }
        danger={confirmKind === "freeze"}
        confirmLabel={
          confirmKind === "create"
            ? "Yes, start the allowance"
            : confirmKind === "walkthrough"
              ? "Yes, watch it work"
              : confirmKind === "freeze"
                ? "Yes, pause it instantly"
                : "Yes, start it again"
        }
        simulationParams={
          confirmKind === "create" && canSign && fundXlm > 0 && capXlm > 0
            ? {
                operation: "vault_create_allowance",
                beneficiary: beneficiaryInput.trim(),
                periodSecs: 7 * 86_400,
                maxPerPeriodXlm: capXlm,
                initialFundXlm: fundXlm,
                merchantAllowlist: merchantInput.trim()
                  ? [merchantInput.trim()]
                  : [],
              }
            : (confirmKind === "freeze" || confirmKind === "unfreeze") &&
                canSign &&
                policy
              ? {
                  operation: "vault_set_frozen",
                  beneficiary: policy.beneficiary,
                  frozen: confirmKind === "freeze",
                }
              : null
        }
        busy={busy}
        onConfirm={executeConfirmedAction}
        onCancel={() => setConfirmKind(null)}
      />
    </div>
  );
}
