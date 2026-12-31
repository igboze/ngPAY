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

  const loadVault = useCallback(
    async (sponsor = "", beneficiary = "") => {
      try {
        const qs = new URLSearchParams();
        if (sponsor.startsWith("G")) qs.set("sponsor", sponsor);
        if (beneficiary.startsWith("G")) qs.set("beneficiary", beneficiary);
        const res = await fetch(`/api/vault?${qs.toString()}`);
        const data = await res.json();
        if (data?.events) setEvents(data.events);
        if (sponsor && beneficiary) {
          setPolicy(data?.policy || null);
          setHasPqGuardian(Boolean(data?.hasPqGuardian));
          setPolicyChecked(true);
        }
      } catch {
        // ignore transient read error
      } finally {
        setLoadingEvents(false);
      }
    },
    []
  );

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
  const fundFmt = formatFiatFirstFromXlm(fundXlm, { ngnPerUsd, xlmUsd }, currency);
  const capFmt = formatFiatFirstFromXlm(capXlm, { ngnPerUsd, xlmUsd }, currency);
  const feeFmt = formatFiatFirstFromXlm(feeXlm, { ngnPerUsd, xlmUsd }, currency);
  const totalFmt = formatFiatFirstFromXlm(
    fundXlm + feeXlm,
    { ngnPerUsd, xlmUsd },
    currency
  );

  const benValidation = beneficiaryInput.trim()
    ? validateStellarAddress(beneficiaryInput, "Recipient wallet")
    : null;
  const merchValidation = merchantInput.trim()
    ? validateStellarAddress(merchantInput, "Approved merchant wallet")
    : null;

  const handleRequestCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTxNotice(null);

    const benErr = validateStellarAddress(beneficiaryInput, "Recipient wallet");
    if (benErr) {
      setError({
        code: "INVALID_ADDRESS",
        message: benErr,
        nextStep:
          "Ask your family member or teammate for their Stellar G... address, or click 'Load example' to try with a sample Testnet address.",
      });
      return;
    }
    if (merchValidation) {
      setError({
        code: "INVALID_ADDRESS",
        message: merchValidation,
        nextStep: "Fix the approved merchant address or leave it blank to allow any merchant.",
      });
      return;
    }
    if (fundXlm <= 0 || capXlm <= 0) {
      setError({
        code: "INVALID_AMOUNT",
        message: `Enter both a Total Deposit and a Weekly Spending Limit in ${currency}.`,
        nextStep: "Both amounts must be greater than zero.",
      });
      return;
    }
    if (capNum > fundNum) {
      setError({
        code: "CAP_EXCEEDS_DEPOSIT",
        message: "The weekly spending limit is bigger than the total deposit.",
        nextStep:
          "Lower the weekly limit to at most the deposit amount, or increase the deposit — otherwise the first week could drain the whole budget.",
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
        message: "Enter sample amounts or click 'Load example' first.",
        nextStep: "Both deposit and weekly cap must be greater than zero.",
      });
      return;
    }
    if (capNum > fundNum) {
      setError({
        code: "CAP_EXCEEDS_DEPOSIT",
        message: "The weekly limit is bigger than the deposit.",
        nextStep: "Lower the weekly limit or raise the deposit so the limit is at most the deposit.",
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
          label: `Spending budget funded (${fundFmt.primaryFiat}) on Stellar Testnet.`,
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
            weeklyCapXlm: Math.min(500, Math.max(5, capXlm)),
            fundXlm: Math.min(1000, Math.max(10, fundXlm)),
            spendXlm: Math.min(500, Math.max(1, spendXlm)),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || "Testnet budget walkthrough failed.");
        }
        setDemoResult(data);
        setLookupSponsor(data.accounts.sponsor);
        setLookupBeneficiary(data.accounts.beneficiary);
        await loadVault(data.accounts.sponsor, data.accounts.beneficiary);
      } else if ((confirmKind === "freeze" || confirmKind === "unfreeze") && policy) {
        const frozen = confirmKind === "freeze";
        const res = await executeContractCall({
          operation: "vault_set_frozen",
          beneficiary: policy.beneficiary,
          frozen,
        });
        setTxNotice({
          label: frozen
            ? "Spending budget paused immediately."
            : "Spending budget reactivated.",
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
      "ngPAY Orbit — Backup Emergency Lock Key (Stellar Testnet)",
      "Keep this file private. Anyone with this secret can freeze your budget.",
      "This key exists only in your browser session — if you lose this backup, the backup lock cannot be used after a reload.",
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
        label: "Backup emergency lock key activated on Stellar Testnet.",
        hash: tx.hash,
        explorerUrl: tx.explorerUrl,
      });
      if (publicKey && (policy?.beneficiary || beneficiaryInput.trim())) {
        setLookupSponsor(publicKey);
        await loadVault(publicKey, policy?.beneficiary || beneficiaryInput.trim());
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
    const benErr = validateStellarAddress(targetBen, "Recipient wallet");
    if (benErr) {
      setError({
        code: "INVALID_ADDRESS",
        message: "Select or enter the budget recipient's address to lock.",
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
      const signed = signPqEmergencyFreeze({
        secretKeyHex: pqKeys.secretKeyHex,
        sponsor: publicKey,
        beneficiary: targetBen,
        reason: "emergency-lock",
      });

      const tx = await executeContractCall({
        operation: "vault_pq_emergency_freeze",
        sponsor: publicKey,
        beneficiary: targetBen,
        messageHex: signed.messageHex,
        signatureHex: signed.signatureHex,
      });
      setTxNotice({
        label: "Emergency lock confirmed on Stellar Testnet.",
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
    const spErr = validateStellarAddress(lookupSponsor, "Sponsor wallet");
    const benErr = validateStellarAddress(lookupBeneficiary, "Recipient wallet");
    if (spErr || benErr) {
      setError({
        code: "INVALID_ADDRESS",
        message: spErr || benErr || "Enter valid Stellar G... addresses.",
        nextStep: "Or tap 'Load example budget' to inspect a live Testnet budget.",
      });
      return;
    }
    loadVault(lookupSponsor.trim(), lookupBeneficiary.trim());
  };

  const maxCapXlm = policy ? fromStroops(policy.max_per_period) : 0;
  const winSpentXlm = policy ? fromStroops(policy.window_spent) : 0;
  const remBalXlm = policy ? fromStroops(policy.balance) : 0;
  const usedPct = maxCapXlm > 0 ? Math.min(100, (winSpentXlm / maxCapXlm) * 100) : 0;

  return (
    <div className="space-y-7">
      <div className="space-y-1.5">
        <div className="mono-label text-[#34D399]">
          Orbit Vault · Family &amp; Team Budgets · Live on Stellar Testnet
        </div>
        <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Send money with a weekly spending limit — and a 1-tap pause.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Set a weekly allowance for a family member, teammate, or vendor, with
          optional approved recipients and an emergency lock if a phone or key
          is ever lost.
        </p>
      </div>

      {/* P0 #4: Upfront Wallet-Gate Signposting BEFORE the form */}
      {!canSign && modeTab === "budget" && (
        <div className="rounded-2xl bg-[#0B1210] border border-[#10B981]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm">
            <Wallet className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#F3F7F5]">
                You&apos;ll connect a Stellar wallet to set up a budget — about
                30 seconds.
              </strong>{" "}
              <span className="text-[#9FB3AA]">
                No wallet yet? Start a free Testnet demo wallet in the connect
                menu.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={openWalletModal}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Connect or Start Wallet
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
            Verify on Ledger ({shortenStellar(txNotice.hash, 5)})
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
                Set a Budget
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
                Guided Walkthrough
              </button>
            </div>

            <button
              type="button"
              onClick={loadExampleBudgetForm}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#050908] hover:bg-white/[0.06] border border-white/[0.12] text-xs font-semibold text-[#34D399] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Load example
            </button>
          </div>

          {modeTab === "budget" ? (
            <div className="space-y-6">
              <form onSubmit={handleRequestCreate} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                      Recipient Wallet (Family / Staff · starts with G)
                    </label>
                    <input
                      value={beneficiaryInput}
                      onChange={(e) => setBeneficiaryInput(e.target.value)}
                      required
                      placeholder="Paste recipient Stellar address (G...)"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50 outline-none focus:border-[#10B981]"
                    />
                    {benValidation ? (
                      <p className="text-xs text-[#F87171] mt-1">
                        {benValidation}
                      </p>
                    ) : (
                      <p className="text-xs text-[#9FB3AA] mt-1 leading-relaxed">
                        Their Stellar wallet address — 56 characters starting
                        with G. They need a Stellar wallet to receive and
                        spend: they can start a free Testnet demo wallet in
                        the Telegram bot/Mini App or here on the web, then
                        send you the address.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#9FB3AA] mb-1.5">
                      Approved Merchant Wallet (optional · G...)
                    </label>
                    <input
                      value={merchantInput}
                      onChange={(e) => setMerchantInput(e.target.value)}
                      placeholder="Optional — restrict spending to this G..."
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50 outline-none focus:border-[#10B981]"
                    />
                    {merchValidation && (
                      <p className="text-xs text-[#F87171] mt-1">
                        {merchValidation}
                      </p>
                    )}
                  </div>
                </div>

                {/* Fiat-first deposit & weekly cap */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#9FB3AA]">
                      Budget Amounts ({currency} · Testnet demo)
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
                        Total Budget Deposit ({currency})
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
                          placeholder={currency === "NGN" ? "e.g. 20000" : "e.g. 15"}
                          className="w-full min-h-[44px] pl-8 pr-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                        />
                      </div>
                      <div className="font-mono text-[11px] text-[#9FB3AA] mt-1">
                        {fundXlm > 0
                          ? `≈ ${fundFmt.secondaryFiat} · ${fundFmt.xlmText}`
                          : "XLM equivalent appears here"}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs text-[#9FB3AA] mb-1.5">
                        Weekly Spending Limit ({currency})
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
                          placeholder={currency === "NGN" ? "e.g. 10000" : "e.g. 7"}
                          className="w-full min-h-[44px] pl-8 pr-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-sm text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                        />
                      </div>
                      <div className="font-mono text-[11px] text-[#9FB3AA] mt-1">
                        {capXlm > 0
                          ? `≈ ${capFmt.secondaryFiat} · ${capFmt.xlmText} / week`
                          : "Resets every 7 days"}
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

                <button
                  disabled={busy}
                  type="submit"
                  className="w-full min-h-[48px] py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer transition"
                >
                  {busy
                    ? "Funding Budget..."
                    : canSign
                    ? "Review & Fund Budget"
                    : "Connect Wallet to Set Up Budget"}
                </button>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">
                  How they spend it: the recipient spends from this budget
                  through ngPAY Orbit on Telegram or the web app, up to the
                  weekly limit and only to approved merchants if you set one.
                  Honest current state: this is live on Stellar Testnet with
                  test tokens — no real money moves yet, and you can pause
                  the budget any time below.
                </p>
                {capNum > 0 && fundNum > 0 && capNum > fundNum && (
                  <p className="text-xs text-[#F59E0B]">
                    Weekly limit is bigger than the deposit — lower the limit
                    or raise the deposit before funding.
                  </p>
                )}
              </form>

              {/* Plain-English Backup Emergency Lock (protocol details tucked under Advanced) */}
              <div className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-sm text-[#F3F7F5] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#F59E0B]" />
                    Backup Emergency Lock
                  </div>
                  <span className="font-mono text-[11px] text-[#9FB3AA]">
                    OPTIONAL SAFETY KEY
                  </span>
                </div>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">
                  Add a separate backup lock key so you can pause this budget
                  instantly if your main wallet or phone is ever lost or stolen.
                </p>
                <div className="rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/40 px-3.5 py-3 text-xs text-[#F3F7F5] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong className="text-[#F59E0B]">
                      Back this key up before you rely on it.
                    </strong>{" "}
                    The backup key is generated in your browser and held only
                    for this page session —{" "}
                    <strong>reloading the page loses it</strong> unless you
                    download or copy it right after activating. There is no
                    recovery: we never see the secret.
                  </div>
                </div>
                {guardianConfirm && !pqKeys && (
                  <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/40 p-3.5 text-xs space-y-2.5">
                    <p className="text-[#F3F7F5] leading-relaxed">
                      Activate a new backup lock key for your wallet? This
                      replaces any previous backup key, and the new secret
                      will exist only in this browser session until you back
                      it up.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleBindGuardian}
                        className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#F59E0B] text-[#050908] font-bold cursor-pointer disabled:opacity-45"
                      >
                        Yes, activate backup lock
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
                    1. Activate Backup Lock Key
                  </button>
                  <button
                    type="button"
                    disabled={busy || !canSign || !pqKeys}
                    onClick={handleEmergencyFreeze}
                    className="min-h-[42px] py-2.5 px-3 rounded-xl bg-[#F87171]/15 hover:bg-[#F87171]/25 border border-[#F87171]/40 disabled:opacity-40 text-[#F87171] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    2. Trigger Emergency Lock
                  </button>
                </div>
                {!canSign && (
                  <p className="text-xs text-[#9FB3AA]">
                    Connect a wallet above to activate or trigger the backup
                    lock.
                  </p>
                )}
                {canSign && !pqKeys && (
                  <p className="text-xs text-[#9FB3AA]">
                    &ldquo;Trigger Emergency Lock&rdquo; unlocks after step 1
                    creates your backup key in this session.
                  </p>
                )}
                {pqKeys && (
                  <div className="space-y-2.5">
                    <div className="font-mono text-xs text-[#34D399]">
                      Backup lock key ready — generated in your browser,
                      secret never sent to our server, held only for this
                      page session.
                    </div>
                    {!keyBackedUp && (
                      <p className="text-xs text-[#F59E0B] font-semibold">
                        Not backed up yet — download or copy it now; a reload
                        loses it.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={downloadBackupKey}
                        className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#F59E0B] text-[#050908] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download backup key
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
                          ? "Secret copied — store it safely"
                          : "Copy secret key"}
                      </button>
                    </div>
                  </div>
                )}

                <details className="pt-2 border-t border-white/[0.06] group">
                  <summary className="list-none cursor-pointer flex items-center justify-between text-xs text-[#9FB3AA] hover:text-[#F3F7F5]">
                    <span className="mono-label">
                      Advanced / How the backup lock works (ML-DSA-65)
                    </span>
                    <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-2 text-xs text-[#9FB3AA] leading-relaxed">
                    Uses Stellar Protocol 30&apos;s native post-quantum
                    signature check (NIST FIPS 204 ML-DSA-65, 1,952-byte public
                    key &amp; 3,309-byte signature) verified directly inside the
                    Orbit Vault smart contract.{" "}
                    <strong className="text-[#F59E0B]">Custody note:</strong>{" "}
                    The backup key is generated and used only in your browser —
                    the secret never leaves this device and is lost when you
                    reload. Mainnet custody will additionally require a backed-up
                    / hardware-held guardian key.
                  </p>
                </details>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRequestWalkthrough} className="space-y-4">
              <p className="text-xs sm:text-sm text-[#9FB3AA] leading-relaxed">
                See all 4 budget steps settle on Stellar Testnet with zero
                setup: fund a weekly allowance, pay an approved merchant, bind a
                backup emergency lock, and pause the budget using that backup
                signature.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#9FB3AA] mb-1">
                    Deposit ({currency})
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
                    Weekly Limit ({currency})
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
                    Sample Spend ({currency})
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
                  ? "Running 4 Live Testnet Steps (~25s)..."
                  : "Review & Run Testnet Budget Walkthrough"}
              </button>

              {demoResult && (
                <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-3 text-xs">
                  <div className="flex items-center gap-2 font-bold text-[#34D399]">
                    <CheckCircle2 className="w-4 h-4" />
                    All 4 steps settled on Stellar Testnet.
                  </div>
                  <div className="space-y-1.5 font-mono text-xs">
                    {[
                      {
                        label: "1. Funded weekly budget",
                        tx: demoResult.txs.createAllowance,
                      },
                      {
                        label: "2. Paid approved merchant",
                        tx: demoResult.txs.spendAllowance,
                      },
                      {
                        label: "3. Activated backup lock key",
                        tx: demoResult.txs.setPqGuardian,
                      },
                      {
                        label: "4. Locked budget with backup key",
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

        {/* Right: Check an Active Budget + Recent Receipts */}
        <div className="lg:col-span-5 min-w-0 space-y-5">
          <div className="orbit-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                Check an Active Budget
              </h2>
              <button
                type="button"
                onClick={loadExampleLookup}
                className="text-xs font-semibold text-[#34D399] hover:underline cursor-pointer"
              >
                Load example
              </button>
            </div>

            {publicKey && (
              <p className="text-xs text-[#9FB3AA]">
                Your connected wallet is filled in as the budget owner —
                add the recipient to see your budget.
              </p>
            )}
            <div className="space-y-2 text-xs">
              <input
                value={lookupSponsor}
                onChange={(e) => setLookupSponsor(e.target.value)}
                placeholder="Budget owner wallet (G...)"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
              />
              <div className="flex gap-2">
                <input
                  value={lookupBeneficiary}
                  onChange={(e) => setLookupBeneficiary(e.target.value)}
                  placeholder="Recipient wallet (G...)"
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.12] font-mono text-xs text-[#F3F7F5] placeholder:text-[#9FB3AA]/50"
                />
                <button
                  type="button"
                  onClick={handleLookupCheck}
                  className="px-3.5 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] hover:bg-white/[0.06] text-[#F3F7F5] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  Check
                </button>
              </div>
            </div>

            {policy ? (
              <div className="rounded-xl bg-[#050908]/85 border border-white/[0.08] p-4 space-y-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="mono-label text-[#9FB3AA]">
                      Remaining Balance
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
                      {policy.frozen ? "PAUSED" : "ACTIVE"}
                    </span>
                    {hasPqGuardian && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#F59E0B]">
                        <Lock className="w-3 h-3" />
                        BACKUP LOCK ON
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-1 font-mono text-xs text-[#9FB3AA]">
                    <span>
                      Spent: {formatPrimaryFiat(winSpentXlm)} (
                      {winSpentXlm.toFixed(1)} XLM)
                    </span>
                    <span>
                      Limit: {formatPrimaryFiat(maxCapXlm)} (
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
                    Approved merchants:{" "}
                    <strong className="text-[#F3F7F5]">
                      {policy.merchant_allowlist?.length || 0}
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
                    {copiedAddr === "ben" ? "Copied" : "Copy recipient"}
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
                    {policy.frozen ? "Unpause Budget" : "Pause Budget Now"}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#9FB3AA]">
                {policyChecked
                  ? "No active budget found for those two Stellar addresses."
                  : "Enter a budget owner and recipient wallet above, or tap 'Load example' to inspect a live Testnet budget."}
              </p>
            )}
          </div>

          <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="mono-label text-[#9FB3AA]">
              Recent Budget Receipts (Stellar Testnet)
            </div>
            {loadingEvents ? (
              <div className="space-y-2" aria-label="Loading budget receipts">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-10 rounded-lg bg-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            ) : events.length === 0 ? (
              <p className="text-xs text-[#9FB3AA]">No recent receipts yet.</p>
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
                        {String(ev.topics?.[0] || "budget_event").replace(
                          /_/g,
                          " "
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
            ? "Confirm Spending Budget"
            : confirmKind === "walkthrough"
            ? "Confirm Testnet Walkthrough"
            : confirmKind === "freeze"
            ? "Pause Spending Budget?"
            : "Unpause Spending Budget?"
        }
        subtitle="Review recipient, limit, and fees before signing"
        recipientAddress={
          confirmKind === "create"
            ? beneficiaryInput.trim()
            : confirmKind === "freeze" || confirmKind === "unfreeze"
            ? policy?.beneficiary
            : undefined
        }
        recipientLabel={
          confirmKind === "create"
            ? `Funding budget for ${shortenStellar(beneficiaryInput.trim(), 6)} — correct?`
            : "Budget recipient"
        }
        amountFiat={
          confirmKind === "freeze" || confirmKind === "unfreeze"
            ? "$0.00 (status change only)"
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
            ? `${feeFmt.primaryFiat} network fee`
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
                  label: "Weekly Limit",
                  value: `${capFmt.primaryFiat} / week`,
                  subvalue: `≈ ${capFmt.xlmText}`,
                  mono: true,
                  accent: "emerald",
                },
                ...(confirmKind === "create" && merchantInput.trim()
                  ? [
                      {
                        label: "Approved Merchant Only",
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
            ? "Confirm & Fund Budget"
            : confirmKind === "walkthrough"
            ? "Run Walkthrough"
            : confirmKind === "freeze"
            ? "Pause Budget"
            : "Unpause Budget"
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
