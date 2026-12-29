"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ShieldCheck,
  Lock,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Activity,
  Search,
  KeyRound,
  Snowflake,
  Wallet,
} from "lucide-react";
import { fromStroops, shortenStellar } from "@/lib/format";
import { stellarExpertContractUrl, stellarExpertTxUrl } from "@/lib/stellar-config";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";

interface AllowancePolicy {
  sponsor: string;
  beneficiary: string;
  token: string;
  period_secs: string | number;
  max_per_period: string;
  window_start: string | number;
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
    message: string;
    publicKeyPreview: string;
  };
  txs: {
    createAllowance: { hash: string; explorerUrl: string };
    spendAllowance: { hash: string; explorerUrl: string };
    setPqGuardian: { hash: string; explorerUrl: string };
    pqEmergencyFreeze: { hash: string; explorerUrl: string };
  };
}

const DEFAULT_SPONSOR =
  "GBEUAHGH7F3M5EDAAM6FDOD3HQ4XYYN4656LEKPEP6NCKCPLEZU3N3GJ";
const DEFAULT_BENEFICIARY =
  "GBBSC4T3VKGNWOZEJKTM56GHDQEUYTDD27WI5FIR4FOCYHGH3CO7YWTT";
const DEFAULT_MERCHANT =
  "GAJFGWSRXR7AWFHL4RLK5SI2OR7PSD4SGGC5GRMFGLQNVLL3XXJCETC4";

export default function VaultPage() {
  const { publicKey, canSign, createDemoWallet, executeContractCall } =
    useStellarWallet();
  const { haptic } = useTelegram();

  const [vaultId, setVaultId] = useState("");
  const [events, setEvents] = useState<
    Array<{
      id: string;
      ledger: number;
      txHash: string;
      topics: unknown[];
      value?: Record<string, unknown> | null;
    }>
  >([]);

  // Live on-chain policy inspector
  const [lookupSponsor, setLookupSponsor] = useState(DEFAULT_SPONSOR);
  const [lookupBeneficiary, setLookupBeneficiary] =
    useState(DEFAULT_BENEFICIARY);
  const [policy, setPolicy] = useState<AllowancePolicy | null>(null);
  const [hasPqGuardian, setHasPqGuardian] = useState(false);

  // Connected-wallet interactive vault creation & management
  const [modeTab, setModeTab] = useState<"manage" | "demo">("manage");
  const [beneficiaryInput, setBeneficiaryInput] = useState(DEFAULT_BENEFICIARY);
  const [merchantInput, setMerchantInput] = useState(DEFAULT_MERCHANT);
  const [weeklyCapXlm, setWeeklyCapXlm] = useState(50);
  const [fundXlm, setFundXlm] = useState(100);
  const [spendXlm, setSpendXlm] = useState(20);

  // Real client/server FIPS 204 ML-DSA-65 Guardian Keypair state
  const [pqKeys, setPqKeys] = useState<{
    publicKeyHex: string;
    secretKeyHex: string;
    publicKeyBytes: number;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txNotice, setTxNotice] = useState<{
    label: string;
    hash: string;
    explorerUrl: string;
  } | null>(null);
  const [demoResult, setDemoResult] = useState<VaultDemoResult | null>(null);

  const loadVault = useCallback(
    async (sponsor = lookupSponsor, beneficiary = lookupBeneficiary) => {
      const qs = new URLSearchParams();
      if (sponsor.startsWith("G")) qs.set("sponsor", sponsor);
      if (beneficiary.startsWith("G")) qs.set("beneficiary", beneficiary);
      const res = await fetch(`/api/vault?${qs.toString()}`);
      const data = await res.json();
      if (data?.vaultContractId) setVaultId(data.vaultContractId);
      if (data?.events) setEvents(data.events);
      setPolicy(data?.policy || null);
      setHasPqGuardian(Boolean(data?.hasPqGuardian));
    },
    [lookupBeneficiary, lookupSponsor]
  );

  useEffect(() => {
    loadVault();
  }, [loadVault]);

  const handleCreateAllowance = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTxNotice(null);
    setBusy(true);
    try {
      const res = await executeContractCall({
        operation: "vault_create_allowance",
        beneficiary: beneficiaryInput.trim(),
        periodSecs: 7 * 86_400,
        maxPerPeriodXlm: Number(weeklyCapXlm),
        initialFundXlm: Number(fundXlm),
        merchantAllowlist: merchantInput.trim() ? [merchantInput.trim()] : [],
      });
      setTxNotice({
        label: "Delegated Allowance Vault Created On-Chain",
        hash: res.hash,
        explorerUrl: res.explorerUrl,
      });
      if (publicKey) {
        setLookupSponsor(publicKey);
        setLookupBeneficiary(beneficiaryInput.trim());
        await loadVault(publicKey, beneficiaryInput.trim());
      }
      haptic("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create allowance failed");
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFreeze = async (frozen: boolean) => {
    if (!policy) return;
    setError(null);
    setTxNotice(null);
    setBusy(true);
    try {
      const res = await executeContractCall({
        operation: "vault_set_frozen",
        beneficiary: policy.beneficiary,
        frozen,
      });
      setTxNotice({
        label: frozen ? "Vault Frozen (1-Tap)" : "Vault Unfrozen",
        hash: res.hash,
        explorerUrl: res.explorerUrl,
      });
      await loadVault();
      haptic("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Freeze toggle failed");
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAndRegisterPq = async () => {
    setError(null);
    setTxNotice(null);
    setBusy(true);
    try {
      const keyRes = await fetch("/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate_pq_keys" }),
      });
      const keys = await keyRes.json();
      if (!keyRes.ok) throw new Error(keys.error || "Keygen failed");
      setPqKeys(keys);

      const tx = await executeContractCall({
        operation: "vault_set_pq_guardian",
        mlDsa65PubkeyHex: keys.publicKeyHex,
      });
      setTxNotice({
        label: "Real 1,952-Byte FIPS 204 ML-DSA-65 Guardian Registered!",
        hash: tx.hash,
        explorerUrl: tx.explorerUrl,
      });
      if (publicKey) {
        setLookupSponsor(publicKey);
        await loadVault(publicKey, lookupBeneficiary);
      }
      haptic("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "PQ guardian registration failed");
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteRealPqFreeze = async () => {
    if (!pqKeys || !publicKey) return;
    setError(null);
    setTxNotice(null);
    setBusy(true);
    try {
      const targetBen = policy?.beneficiary || beneficiaryInput.trim();
      const signRes = await fetch("/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sign_pq_freeze",
          secretKeyHex: pqKeys.secretKeyHex,
          sponsor: publicKey,
          beneficiary: targetBen,
          reason: "user-triggered-pq-freeze",
        }),
      });
      const signed = await signRes.json();
      if (!signRes.ok) throw new Error(signed.error || "ML-DSA-65 sign failed");

      const tx = await executeContractCall({
        operation: "vault_pq_emergency_freeze",
        sponsor: publicKey,
        beneficiary: targetBen,
        messageHex: signed.messageHex,
        signatureHex: signed.signatureHex,
      });
      setTxNotice({
        label: "CAP-87 ML-DSA-65 Post-Quantum Emergency Freeze Confirmed On-Chain!",
        hash: tx.hash,
        explorerUrl: tx.explorerUrl,
      });
      await loadVault(publicKey, targetBen);
      haptic("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "PQ emergency freeze failed");
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const runDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDemoResult(null);
    setBusy(true);
    try {
      const res = await fetch("/api/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "demo_lifecycle",
          weeklyCapXlm: Number(weeklyCapXlm),
          fundXlm: Number(fundXlm),
          spendXlm: Number(spendXlm),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Vault demo failed.");
        haptic("error");
        return;
      }
      setDemoResult(data);
      setLookupSponsor(data.accounts.sponsor);
      setLookupBeneficiary(data.accounts.beneficiary);
      await loadVault(data.accounts.sponsor, data.accounts.beneficiary);
      haptic("success");
    } finally {
      setBusy(false);
    }
  };

  const maxCap = policy ? fromStroops(policy.max_per_period) : 0;
  const winSpent = policy ? fromStroops(policy.window_spent) : 0;
  const usedPct = maxCap > 0 ? Math.min(100, (winSpent / maxCap) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
            Delegated Policy Vault + Real CAP-87 ML-DSA-65 Guardian
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Rolling-window family/team/agent allowances with merchant allowlists
            and genuine <strong>NIST FIPS 204 ML-DSA-65</strong> post-quantum
            emergency locks verified natively on Stellar Protocol 30.
          </p>
        </div>
        {vaultId && (
          <a
            href={stellarExpertContractUrl(vaultId)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-xs font-mono text-emerald-300"
          >
            {shortenStellar(vaultId, 6)} <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {txNotice && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/35 px-4 py-3 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            {txNotice.label}
          </span>
          <a
            href={txNotice.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sky-400 hover:underline font-mono inline-flex items-center gap-1"
          >
            {shortenStellar(txNotice.hash, 6)} <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Manage With Wallet vs 1-Click 4-Tx Real ML-DSA-65 Demo */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex items-center gap-2 bg-black/40 p-1 rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => setModeTab("manage")}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                modeTab === "manage"
                  ? "bg-emerald-500 text-black"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              Manage With My Wallet
            </button>
            <button
              type="button"
              onClick={() => setModeTab("demo")}
              className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                modeTab === "demo"
                  ? "bg-amber-400 text-black"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              1-Click 4-Tx Real ML-DSA-65 Demo
            </button>
          </div>

          {modeTab === "manage" ? (
            <div className="space-y-5">
              {!canSign && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Connect Freighter/xBull or create a 1-Click Testnet Signer
                    to deploy &amp; control your own Policy Vault.
                  </span>
                  <button
                    type="button"
                    onClick={createDemoWallet}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-bold text-xs cursor-pointer"
                  >
                    Create Testnet Signer
                  </button>
                </div>
              )}

              <form onSubmit={handleCreateAllowance} className="space-y-3.5">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Beneficiary (Family / Teammate / Agent `G...`)
                    </label>
                    <input
                      value={beneficiaryInput}
                      onChange={(e) => setBeneficiaryInput(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Allowlisted Merchant (`G...`)
                    </label>
                    <input
                      value={merchantInput}
                      onChange={(e) => setMerchantInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Initial Deposit (XLM)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={fundXlm}
                      onChange={(e) => setFundXlm(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      7-Day Rolling Cap (XLM)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={weeklyCapXlm}
                      onChange={(e) => setWeeklyCapXlm(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
                    />
                  </div>
                </div>

                <button
                  disabled={busy || !canSign}
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-extrabold text-sm cursor-pointer"
                >
                  {busy
                    ? "Signing create_allowance..."
                    : "Sign & Fund Delegated Allowance Vault"}
                </button>
              </form>

              {/* Real FIPS 204 ML-DSA-65 Guardian Controls */}
              <div className="rounded-2xl bg-black/35 border border-amber-400/25 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-xs text-amber-300 flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4" />
                    CAP-87 Post-Quantum ML-DSA-65 Guardian Controls
                  </div>
                  <span className="text-[10px] font-mono text-zinc-400">
                    1,952B pk · 3,309B sig
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busy || !canSign}
                    onClick={handleGenerateAndRegisterPq}
                    className="py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-black font-bold text-xs cursor-pointer"
                  >
                    1. Generate &amp; Bind ML-DSA-65 Key
                  </button>
                  <button
                    type="button"
                    disabled={busy || !canSign || !pqKeys}
                    onClick={handleExecuteRealPqFreeze}
                    className="py-2.5 px-3 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 disabled:opacity-40 text-red-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    2. Trigger Real ML-DSA-65 Freeze
                  </button>
                </div>
                {pqKeys && (
                  <div className="text-[10px] font-mono text-emerald-300 break-all bg-black/40 p-2 rounded-lg">
                    Active FIPS 204 Pubkey ({pqKeys.publicKeyBytes}B):{" "}
                    {pqKeys.publicKeyHex.slice(0, 48)}...
                  </div>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={runDemo} className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Executes <strong>4 REAL Stellar Testnet transactions</strong>:{" "}
                (1) <code>create_allowance</code>, (2) beneficiary{" "}
                <code>spend_allowance</code>, (3) <code>set_pq_guardian</code>{" "}
                with a <strong>real 1,952-byte FIPS 204 ML-DSA-65 key</strong>,
                and (4) <strong><code>pq_emergency_freeze</code></strong>{" "}
                verified on-chain by Stellar Protocol 30&apos;s native{" "}
                <code>ml_dsa_65_verify</code> host function (submitted without
                sponsor Ed25519 signature!).
              </p>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Fund (XLM)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    value={fundXlm}
                    onChange={(e) => setFundXlm(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Weekly Cap
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={500}
                    value={weeklyCapXlm}
                    onChange={(e) => setWeeklyCapXlm(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Spend (XLM)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={spendXlm}
                    onChange={(e) => setSpendXlm(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
                  />
                </div>
              </div>

              <button
                disabled={busy}
                type="submit"
                className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-black font-extrabold text-sm cursor-pointer"
              >
                {busy
                  ? "Running 4 Live Testnet Txs incl. Real ML-DSA-65 Verify (~25s)..."
                  : "Execute Live Delegated Vault + REAL CAP-87 ML-DSA-65 Freeze"}
              </button>

              {demoResult && (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-4 space-y-3 text-xs">
                  <div className="flex items-center gap-2 font-bold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4" />
                    All 4 Txs Confirmed — Including Genuine FIPS 204 ML-DSA-65 Freeze!
                  </div>
                  <div className="bg-black/40 rounded-lg p-2.5 font-mono text-[11px] text-amber-200 space-y-0.5">
                    <div>
                      Algorithm: {demoResult.pqProof.algorithm} (ctx:{" "}
                      {demoResult.pqProof.context})
                    </div>
                    <div>
                      Key: {demoResult.pqProof.publicKeyBytes}B · Sig:{" "}
                      {demoResult.pqProof.signatureBytes}B · Pub:{" "}
                      {demoResult.pqProof.publicKeyPreview}
                    </div>
                  </div>
                  <div className="space-y-1.5 font-mono">
                    {[
                      { label: "1. create_allowance", tx: demoResult.txs.createAllowance },
                      { label: "2. spend_allowance (beneficiary)", tx: demoResult.txs.spendAllowance },
                      { label: "3. set_pq_guardian (1,952B FIPS 204)", tx: demoResult.txs.setPqGuardian },
                      { label: "4. pq_emergency_freeze (3,309B ML-DSA-65!)", tx: demoResult.txs.pqEmergencyFreeze },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between bg-black/40 rounded-lg px-3 py-2"
                      >
                        <span className="text-zinc-200">{row.label}</span>
                        <a
                          href={row.tx.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-400 hover:underline inline-flex items-center gap-1"
                        >
                          {shortenStellar(row.tx.hash, 6)}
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

        {/* Right: Live On-Chain Policy Inspector + Decoded Vault Events */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-6 space-y-4">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Search className="w-4 h-4 text-emerald-400" />
              Live On-Chain Policy Inspector
            </h3>
            <div className="space-y-2 text-xs">
              <input
                value={lookupSponsor}
                onChange={(e) => setLookupSponsor(e.target.value)}
                placeholder="Sponsor G..."
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-[11px]"
              />
              <div className="flex gap-2">
                <input
                  value={lookupBeneficiary}
                  onChange={(e) => setLookupBeneficiary(e.target.value)}
                  placeholder="Beneficiary G..."
                  className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => loadVault(lookupSponsor, lookupBeneficiary)}
                  className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 font-bold cursor-pointer"
                >
                  Inspect
                </button>
              </div>
            </div>

            {policy ? (
              <div className="rounded-xl bg-black/40 border border-white/10 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">
                    Balance: {fromStroops(policy.balance).toFixed(2)} XLM
                  </span>
                  <div className="flex items-center gap-1.5">
                    {hasPqGuardian && (
                      <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 font-mono text-[10px]">
                        ML-DSA-65 ✓
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                        policy.frozen
                          ? "bg-red-500/20 text-red-300"
                          : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      {policy.frozen ? "FROZEN" : "ACTIVE"}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between font-mono text-[11px] text-zinc-400">
                    <span>Window Spent: {winSpent.toFixed(1)} XLM</span>
                    <span>Cap: {maxCap.toFixed(1)} XLM</span>
                  </div>
                  <div className="h-2 rounded-full bg-black/60 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400"
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                </div>

                <div className="text-[11px] font-mono text-zinc-400">
                  Allowlisted Merchants: {policy.merchant_allowlist?.length || 0}
                  {policy.merchant_allowlist?.[0] && (
                    <span className="text-zinc-300">
                      {" "}
                      ({shortenStellar(policy.merchant_allowlist[0], 5)})
                    </span>
                  )}
                </div>

                {canSign && publicKey === policy.sponsor && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleFreeze(!policy.frozen)}
                    className="w-full py-2 rounded-lg bg-white/10 hover:bg-white/15 font-bold text-xs cursor-pointer"
                  >
                    {policy.frozen ? "Unfreeze Vault" : "1-Tap Freeze Vault"}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No allowance policy found for this (sponsor, beneficiary) pair.
              </p>
            )}
          </div>

          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              Live Vault Events (`ngpay_policy_vault`)
            </h3>
            {events.length === 0 ? (
              <p className="text-xs text-zinc-500">No recent vault events.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto font-mono text-xs">
                {events.slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 bg-black/40 rounded-lg px-3 py-2"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                          String(ev.topics?.[0]).includes("pq")
                            ? "bg-amber-400/20 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {String(ev.topics?.[0] || "VaultEvent")}
                      </span>
                      {ev.value && "amount" in ev.value && (
                        <span className="text-zinc-300">
                          {fromStroops(String(ev.value.amount)).toFixed(1)} XLM
                        </span>
                      )}
                    </div>
                    <a
                      href={stellarExpertTxUrl(ev.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-400 hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      {shortenStellar(ev.txHash, 5)}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-panel rounded-2xl p-5 text-xs text-zinc-400 space-y-1.5">
            <div className="font-bold text-amber-300 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Verified Live Protocol 30 ML-DSA-65 Proof
            </div>
            <p className="leading-relaxed">
              Native host function <code>env.crypto().ml_dsa_65_verify</code>{" "}
              verifies real 3,309-byte FIPS 204 signatures on Stellar Testnet
              with domain context <code>ngPAY-PQ-FREEZE-v1</code>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
