"use client";

import React, { useCallback, useEffect, useState } from "react";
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
} from "lucide-react";
import { formatNgn, formatUsd, fromStroops, shortenStellar, xlmFiatEquivalent } from "@/lib/format";
import { validateGAddress } from "@/lib/human-error";
import { humanizeError } from "@/lib/human-error";
import { stellarExpertTxUrl } from "@/lib/stellar-config";
import { useStellarWallet } from "@/components/WalletProvider";
import { useTelegram } from "@/components/TelegramProvider";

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

  const [events, setEvents] = useState<
    Array<{
      id: string;
      ledger: number;
      txHash: string;
      topics: unknown[];
      value?: Record<string, unknown> | null;
    }>
  >([]);

  const [lookupSponsor, setLookupSponsor] = useState("");
const [lookupBeneficiary, setLookupBeneficiary] = useState("");
  const [policy, setPolicy] = useState<AllowancePolicy | null>(null);
  const [hasPqGuardian, setHasPqGuardian] = useState(false);

  const [modeTab, setModeTab] = useState<"manage" | "simulate">("manage");
  const [beneficiaryInput, setBeneficiaryInput] = useState("");
  const [merchantInput, setMerchantInput] = useState("");
  const [xlmUsd, setXlmUsd] = useState(0.11);
  const [ngnPerUsd, setNgnPerUsd] = useState(1400);
  const loadExample = () => {
    setBeneficiaryInput(DEFAULT_BENEFICIARY);
    setMerchantInput(DEFAULT_MERCHANT);
    setLookupSponsor(DEFAULT_SPONSOR);
    setLookupBeneficiary(DEFAULT_BENEFICIARY);
    setFundXlm(100); setWeeklyCapXlm(50);
  };
  const [weeklyCapXlm, setWeeklyCapXlm] = useState(50);
  const [fundXlm, setFundXlm] = useState(100);
  const [spendXlm, setSpendXlm] = useState(20);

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
      if (data?.events) setEvents(data.events);
      setPolicy(data?.policy || null);
      setHasPqGuardian(Boolean(data?.hasPqGuardian));
    },
    [lookupBeneficiary, lookupSponsor]
  );

  useEffect(() => {
    loadVault();
    fetch("/api/oracles").then((r) => r.json()).then((o) => {
      if (o?.crypto?.xlmUsd) setXlmUsd(o.crypto.xlmUsd);
      if (o?.fx?.ngnPerUsd) setNgnPerUsd(o.fx.ngnPerUsd);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateAllowance = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTxNotice(null);
    const addrErr = validateGAddress(beneficiaryInput) ||
      (merchantInput.trim() ? validateGAddress(merchantInput) : null);
    if (addrErr) { setError(addrErr); return; }
    if (!window.confirm(
      `Fund a weekly budget for ${shortenStellar(beneficiaryInput.trim(), 6)}?\n` +
      `Deposit ${formatUsd(fundXlm * xlmUsd)} (${formatNgn(fundXlm * xlmUsd * ngnPerUsd)} · ${fundXlm} XLM Testnet), ` +
      `weekly cap ${formatUsd(weeklyCapXlm * xlmUsd)} (${formatNgn(weeklyCapXlm * xlmUsd * ngnPerUsd)} · ${weeklyCapXlm} XLM).\n` +
      `Check the recipient address carefully — blockchain payments cannot be reversed. Fee: $0.00 (Testnet demo).`
    )) return;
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
        label: "Family / team budget funded on Stellar Testnet.",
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
      setError(humanizeError(err));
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
        label: frozen ? "Vault frozen immediately." : "Vault reactivated.",
        hash: res.hash,
        explorerUrl: res.explorerUrl,
      });
      await loadVault();
      haptic("success");
    } catch (err) {
      setError(humanizeError(err));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleBindGuardian = async () => {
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
      if (!keyRes.ok) throw new Error(humanizeError(keys.error));
      setPqKeys(keys);

      const tx = await executeContractCall({
        operation: "vault_set_pq_guardian",
        mlDsa65PubkeyHex: keys.publicKeyHex,
      });
      setTxNotice({
        label: "Quantum-safe backup guardian key (ML-DSA-65) bound on Stellar Testnet.",
        hash: tx.hash,
        explorerUrl: tx.explorerUrl,
      });
      if (publicKey) {
        setLookupSponsor(publicKey);
        await loadVault(publicKey, lookupBeneficiary);
      }
      haptic("success");
    } catch (err) {
      setError(humanizeError(err));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const handleEmergencyFreeze = async () => {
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
          reason: "emergency-lock",
        }),
      });
      const signed = await signRes.json();
      if (!signRes.ok) throw new Error(humanizeError(signed.error));

      const tx = await executeContractCall({
        operation: "vault_pq_emergency_freeze",
        sponsor: publicKey,
        beneficiary: targetBen,
        messageHex: signed.messageHex,
        signatureHex: signed.signatureHex,
      });
      setTxNotice({
        label: "Emergency freeze verified via post-quantum guardian (ML-DSA-65).",
        hash: tx.hash,
        explorerUrl: tx.explorerUrl,
      });
      await loadVault(publicKey, targetBen);
      haptic("success");
    } catch (err) {
      setError(humanizeError(err));
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const runSimulation = async (e: React.FormEvent) => {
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
        setError(humanizeError(data?.error));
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
    <div className="space-y-8">
      <div className="space-y-1.5">
        <div className="mono-label text-[#34D399]">
          Orbit Vault · Live on Stellar Testnet
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F3F7F5]">
          Send money with a spending limit — and an emergency freeze.
        </h1>
        <p className="text-sm sm:text-base text-[#9FB3AA] max-w-2xl">
          Fund a family member, remote teammate, or agent with a rolling weekly
          budget and approved merchants. Pause spending in one tap — or trigger
          an emergency lock with a post-quantum backup guardian (ML-DSA-65).
        </p>
      </div>

      {error && (
        <div className="rounded-xl bg-[#F87171]/10 border border-[#F87171]/35 px-4 py-3 text-xs text-[#F87171] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {txNotice && (
        <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/35 px-4 py-3 text-xs text-[#34D399] flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4" />
            {txNotice.label}
          </span>
          <a
            href={txNotice.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[#38BDF8] hover:underline font-mono inline-flex items-center gap-1"
          >
            Check ledger ({shortenStellar(txNotice.hash, 5)})
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Create Budget / Guardian Controls */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-6">
          <div className="flex items-center gap-1.5 bg-[#050908] p-1 rounded-xl border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setModeTab("manage")}
              className={`flex-1 py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                modeTab === "manage"
                  ? "bg-[#10B981] text-[#050908]"
                  : "text-[#9FB3AA] hover:text-[#F3F7F5]"
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              Set a budget
            </button>
            <button
              type="button"
              onClick={() => setModeTab("simulate")}
              className={`flex-1 py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                modeTab === "simulate"
                  ? "bg-[#F59E0B] text-[#050908]"
                  : "text-[#9FB3AA] hover:text-[#F3F7F5]"
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              See how it works (test)
            </button>
          </div>

          {modeTab === "manage" ? (
            <div className="space-y-6">
              {!canSign && (
                <div className="rounded-xl bg-[#0B1210] border border-[#F59E0B]/30 p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[#9FB3AA]">
                    You'll connect a Stellar wallet to set this budget — about
                    30 seconds. No wallet? Start the free Testnet wallet
                    (test money only).
                  </span>
                  <button
                    type="button"
                    onClick={createDemoWallet}
                    className="px-3.5 py-2 rounded-lg bg-[#10B981] text-[#050908] font-bold text-xs cursor-pointer shrink-0"
                  >
                    Start free Testnet wallet
                  </button>
                </div>
              )}

              <div className="flex justify-end">
                <button type="button" onClick={loadExample} className="text-xs font-semibold text-[#34D399] hover:underline cursor-pointer">Load example</button>
              </div>
              <form onSubmit={handleCreateAllowance} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs text-[#9FB3AA] mb-1.5">
                      Recipient Wallet (Family / Staff · G...)
                    </label>
                    <input
                      value={beneficiaryInput}
                      onChange={(e) => setBeneficiaryInput(e.target.value)}
                      placeholder="G... recipient wallet"
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-xs text-[#F3F7F5] outline-none focus:border-[#10B981]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#9FB3AA] mb-1.5">
                      Approved Merchant Wallet (optional · G...)
                    </label>
                    <input
                      value={merchantInput}
                      onChange={(e) => setMerchantInput(e.target.value)}
                      placeholder="G... (optional)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-xs text-[#F3F7F5] outline-none focus:border-[#10B981]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs text-[#9FB3AA] mb-1.5">
                      Total deposit (USD · Testnet demo)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={Number((fundXlm * xlmUsd).toFixed(2))}
                      onChange={(e) => setFundXlm(xlmUsd > 0 ? Math.max(0, Number(e.target.value) / xlmUsd) : 0)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#9FB3AA] mb-1.5">
                      Weekly spending cap (USD)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={Number((weeklyCapXlm * xlmUsd).toFixed(2))}
                      onChange={(e) => setWeeklyCapXlm(xlmUsd > 0 ? Math.max(0, Number(e.target.value) / xlmUsd) : 0)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                    />
                  </div>
                </div>

                <p className="text-[11px] font-mono text-[#9FB3AA]">
                  Deposit {fundXlm.toFixed(2)} XLM ({xlmFiatEquivalent(fundXlm, xlmUsd, ngnPerUsd)}) · weekly cap {weeklyCapXlm.toFixed(2)} XLM ({xlmFiatEquivalent(weeklyCapXlm, xlmUsd, ngnPerUsd)}). At the cap, further spending pauses until the next week. You can lock the budget instantly at any time.
                </p>
                <button
                  disabled={busy || !canSign}
                  type="submit"
                  className="w-full py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer transition"
                >
                  {busy ? "Funding budget..." : canSign ? `Fund budget — ${formatUsd(fundXlm * xlmUsd)}` : "Connect a wallet to fund this budget"}
                </button>
              </form>

              {/* Quantum-Safe Backup Guardian (Plain English first) */}
              <div className="rounded-2xl bg-[#050908] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-sm text-[#F3F7F5] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#F59E0B]" />
                    Emergency Backup Guardian
                  </div>
                  <span className="font-mono text-[10px] text-[#9FB3AA] uppercase tracking-wider">
                    ML-DSA-65 (CAP-87)
                  </span>
                </div>
                <p className="text-xs text-[#9FB3AA] leading-relaxed">
                  Bind a post-quantum backup key so you can lock your vault
                  instantly even if your everyday wallet key is lost or
                  compromised.
                </p>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busy || !canSign}
                    onClick={handleBindGuardian}
                    className="py-2.5 px-3 rounded-xl bg-[#0B1210] hover:bg-white/[0.06] border border-[#F59E0B]/40 disabled:opacity-45 text-[#F59E0B] font-bold text-xs cursor-pointer"
                  >
                    1. Activate Backup Guardian
                  </button>
                  <button
                    type="button"
                    disabled={busy || !canSign || !pqKeys}
                    onClick={handleEmergencyFreeze}
                    className="py-2.5 px-3 rounded-xl bg-[#F87171]/15 hover:bg-[#F87171]/25 border border-[#F87171]/40 disabled:opacity-40 text-[#F87171] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    2. Trigger Emergency Lock
                  </button>
                </div>
                {pqKeys && (
                  <div className="font-mono text-[11px] text-[#34D399]">
                    Backup guardian ready ({pqKeys.publicKeyBytes} bytes verified).
                  </div>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={runSimulation} className="space-y-4">
              <p className="text-xs sm:text-sm text-[#9FB3AA] leading-relaxed">
                Watch the entire Orbit Vault flow settle live on Stellar Testnet
                with zero setup: fund a weekly budget, make an approved merchant
                purchase, bind a quantum-safe backup guardian, and lock the
                vault using that guardian signature.
              </p>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#9FB3AA] mb-1">
                    Deposit (XLM)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    value={fundXlm}
                    onChange={(e) => setFundXlm(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9FB3AA] mb-1">
                    Weekly Cap
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={500}
                    value={weeklyCapXlm}
                    onChange={(e) => setWeeklyCapXlm(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9FB3AA] mb-1">
                    Purchase (XLM)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={spendXlm}
                    onChange={(e) => setSpendXlm(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-sm text-[#F3F7F5]"
                  />
                </div>
              </div>

              <button
                disabled={busy}
                type="submit"
                className="w-full py-3.5 rounded-xl bg-[#F59E0B] hover:bg-[#F59E0B]/90 disabled:opacity-45 text-[#050908] font-extrabold text-sm cursor-pointer"
              >
                {busy
                  ? "Running 4 Live Testnet Steps (~25s)..."
                  : "Run Live Budget + Guardian Freeze Walkthrough"}
              </button>

              {demoResult && (
                <div className="rounded-2xl bg-[#10B981]/10 border border-[#10B981]/35 p-4 space-y-3 text-xs">
                  <div className="flex items-center gap-2 font-bold text-[#34D399]">
                    <CheckCircle2 className="w-4 h-4" />
                    All 4 steps settled on Stellar Testnet.
                  </div>
                  <div className="space-y-1.5 font-mono text-[11px]">
                    {[
                      { label: "1. Funded weekly budget", tx: demoResult.txs.createAllowance },
                      { label: "2. Recipient paid approved merchant", tx: demoResult.txs.spendAllowance },
                      { label: "3. Bound ML-DSA-65 backup guardian", tx: demoResult.txs.setPqGuardian },
                      { label: "4. Locked vault via guardian signature", tx: demoResult.txs.pqEmergencyFreeze },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between bg-[#050908] rounded-lg px-3 py-2"
                      >
                        <span className="text-[#F3F7F5]">{row.label}</span>
                        <a
                          href={row.tx.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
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

        {/* Right: Active Budget Lookup & Recent Vault Receipts */}
        <div className="lg:col-span-5 space-y-5">
          <div className="orbit-card rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base text-[#F3F7F5] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#10B981]" />
                Check an Active Budget
              </h2>
              <span className="mono-label text-[#9FB3AA]">LIVE STATE</span>
            </div>

            <div className="space-y-2 text-xs">
              <input
                value={lookupSponsor}
                onChange={(e) => setLookupSponsor(e.target.value)}
                placeholder="Sponsor wallet (G...)"
                className="w-full px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-[11px] text-[#F3F7F5]"
              />
              <div className="flex gap-2">
                <input
                  value={lookupBeneficiary}
                  onChange={(e) => setLookupBeneficiary(e.target.value)}
                  placeholder="Recipient wallet (G...)"
                  className="flex-1 px-3 py-2 rounded-xl bg-[#050908] border border-white/[0.1] font-mono text-[11px] text-[#F3F7F5]"
                />
                <button
                  type="button"
                  onClick={() => loadVault(lookupSponsor, lookupBeneficiary)}
                  className="px-3.5 py-2 rounded-xl bg-[#0B1210] border border-white/[0.12] hover:bg-white/[0.06] text-[#F3F7F5] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  Check
                </button>
              </div>
            </div>

            {policy ? (
              <div className="rounded-xl bg-[#050908]/85 border border-white/[0.08] p-4 space-y-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="mono-label text-[#9FB3AA]">
                      Remaining Balance
                    </div>
                    <div className="text-xl font-extrabold font-mono text-[#F3F7F5] mt-0.5">
                      {fromStroops(policy.balance).toFixed(2)} XLM
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span
                      className={`px-2.5 py-0.5 rounded font-mono font-bold text-[10px] ${
                        policy.frozen
                          ? "bg-[#F87171]/20 text-[#F87171]"
                          : "bg-[#10B981]/20 text-[#34D399]"
                      }`}
                    >
                      {policy.frozen ? "FROZEN" : "ACTIVE"}
                    </span>
                    {hasPqGuardian && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#F59E0B]">
                        <Lock className="w-3 h-3" />
                        PQ GUARDIAN ON
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between font-mono text-[11px] text-[#9FB3AA]">
                    <span>Spent this period: {winSpent.toFixed(1)} XLM</span>
                    <span>Cap: {maxCap.toFixed(1)} XLM</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#0B1210] overflow-hidden border border-white/[0.06]">
                    <div
                      className="h-full bg-[#10B981]"
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                </div>

                <div className="font-mono text-[11px] text-[#9FB3AA]">
                  Approved merchants:{" "}
                  <span className="text-[#F3F7F5]">
                    {policy.merchant_allowlist?.length || 0}
                  </span>
                </div>

                {canSign && publicKey === policy.sponsor && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleFreeze(!policy.frozen)}
                    className="w-full py-2.5 rounded-xl bg-[#0B1210] border border-white/[0.12] hover:bg-white/[0.06] font-bold text-xs text-[#F3F7F5] cursor-pointer"
                  >
                    {policy.frozen ? "Unfreeze Budget" : "Freeze Budget Now"}
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#9FB3AA]">
                No budget policy found for these two addresses yet.
              </p>
            )}
          </div>

          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <div className="mono-label text-[#9FB3AA]">
              Recent Vault Receipts (Stellar Testnet)
            </div>
            {events.length === 0 ? (
              <p className="text-xs text-[#9FB3AA]">No recent receipts yet.</p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto font-mono text-[11px]">
                {events.slice(0, 6).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 bg-[#050908] rounded-lg px-3 py-2 border border-white/[0.06]"
                  >
                    <span className="text-[#F3F7F5] truncate">
                      {String(ev.topics?.[0] || "vault_event").replace(/_/g, " ")}
                      {ev.value && "amount" in ev.value
                        ? ` · ${fromStroops(String(ev.value.amount)).toFixed(1)} XLM`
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
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
