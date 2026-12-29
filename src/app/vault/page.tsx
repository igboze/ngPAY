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
} from "lucide-react";
import { shortenStellar } from "@/lib/format";
import { stellarExpertContractUrl, stellarExpertTxUrl } from "@/lib/stellar-config";

interface VaultDemoResult {
  accounts: {
    sponsor: string;
    beneficiary: string;
    merchant: string;
  };
  txs: {
    createAllowance: { hash: string; explorerUrl: string };
    spendAllowance: { hash: string; explorerUrl: string };
    setPqGuardian: { hash: string; explorerUrl: string };
    freezeVault: { hash: string; explorerUrl: string };
  };
}

export default function VaultPage() {
  const [vaultId, setVaultId] = useState("");
  const [events, setEvents] = useState<
    Array<{ id: string; ledger: number; txHash: string; topics: unknown[] }>
  >([]);
  const [weeklyCapXlm, setWeeklyCapXlm] = useState(50);
  const [fundXlm, setFundXlm] = useState(100);
  const [spendXlm, setSpendXlm] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VaultDemoResult | null>(null);

  const loadVault = useCallback(async () => {
    const res = await fetch("/api/vault");
    const data = await res.json();
    if (data?.vaultContractId) setVaultId(data.vaultContractId);
    if (data?.events) setEvents(data.events);
  }, []);

  useEffect(() => {
    loadVault();
  }, [loadVault]);

  const runDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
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
        return;
      }
      setResult(data);
      await loadVault();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-emerald-400" />
            Delegated Policy Vault + CAP-87 Post-Quantum Guardian
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Rolling-window family/team/agent spending allowances with merchant
            allowlists, 1-tap sponsor freeze, and Protocol 30{" "}
            <strong>FIPS 204 ML-DSA-65</strong> emergency lock.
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

      <div className="grid lg:grid-cols-12 gap-6">
        <form
          onSubmit={runDemo}
          className="lg:col-span-7 glass-panel rounded-2xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-400" />
              Run 4-Tx Live Testnet Allowance &amp; ML-DSA-65 Lifecycle
            </h2>
          </div>

          <p className="text-xs text-zinc-400 leading-relaxed">
            Demonstrates a diaspora sponsor funding a family/team allowance
            vault on Stellar Testnet: (1) <code>create_allowance</code> with
            rolling weekly budget + allowlisted merchant, (2) beneficiary{" "}
            <code>spend_allowance</code> with zero sponsor re-sign, (3){" "}
            <code>set_pq_guardian</code> registering a 1952-byte{" "}
            <strong>CAP-87 ML-DSA-65</strong> public key, and (4) 1-tap{" "}
            <code>set_frozen</code>.
          </p>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Initial Fund (XLM)
              </label>
              <input
                type="number"
                min={10}
                max={1000}
                value={fundXlm}
                onChange={(e) => setFundXlm(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Weekly Cap (XLM)
              </label>
              <input
                type="number"
                min={5}
                max={500}
                value={weeklyCapXlm}
                onChange={(e) => setWeeklyCapXlm(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                Beneficiary Spend (XLM)
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={spendXlm}
                onChange={(e) => setSpendXlm(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/10 font-mono text-sm"
              />
            </div>
          </div>

          <button
            disabled={busy}
            type="submit"
            className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-black font-extrabold text-sm cursor-pointer"
          >
            {busy
              ? "Executing 4 Real Stellar Testnet Txs (~25s)..."
              : "Execute Live Delegated Vault + CAP-87 ML-DSA Lifecycle"}
          </button>

          {result && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/35 p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                All 4 Transactions Confirmed on Stellar Testnet!
              </div>
              <div className="space-y-2 font-mono">
                {[
                  { label: "1. create_allowance", tx: result.txs.createAllowance },
                  { label: "2. spend_allowance (beneficiary)", tx: result.txs.spendAllowance },
                  { label: "3. set_pq_guardian (ML-DSA-65)", tx: result.txs.setPqGuardian },
                  { label: "4. set_frozen (1-tap lock)", tx: result.txs.freezeVault },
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

        {/* Right: CAP-87 Explainer & Live Events */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400" />
              Why CAP-87 Post-Quantum Emergency Freeze?
            </h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Stellar Protocol 30 (&quot;Bell&quot;) introduced native host
              verification for NIST FIPS 204 <strong>ML-DSA-65</strong>{" "}
              signatures (`env.crypto().ml_dsa_65_verify`). Inside{" "}
              <code>ngpay_policy_vault</code>, a family or corporate treasury
              can bind a 1952-byte post-quantum guardian key with domain context{" "}
              <code>ngPAY-PQ-FREEZE-v1</code> — freezing funds immediately even
              if a primary Ed25519 hot wallet is compromised.
            </p>
          </div>

          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              Live Vault Events (`ngpay_policy_vault`)
            </h3>
            {events.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Execute the lifecycle demo to stream live{" "}
                <code>AllowanceCreated</code> and <code>AllowanceSpent</code>{" "}
                events from Stellar Testnet RPC.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto font-mono text-xs">
                {events.slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between bg-black/40 rounded-lg px-3 py-2"
                  >
                    <span className="text-emerald-300">
                      {String(ev.topics?.[0] || "VaultEvent")}
                    </span>
                    <a
                      href={stellarExpertTxUrl(ev.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-400 hover:underline inline-flex items-center gap-1"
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
