"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { STELLAR_CONFIG } from "@/lib/stellar-config";

export type WalletMode = "kit" | "demo" | null;

export interface ExecuteTxResult {
  hash: string;
  explorerUrl: string;
  returnValue: unknown;
}

export interface StellarWalletState {
  publicKey: string | null;
  walletName: string | null;
  walletMode: WalletMode;
  canSign: boolean;
  xlmBalance: number;
  usdcBalance: number;
  funded: boolean;
  connecting: boolean;
  connectKitWallet: () => Promise<void>;
  createDemoWallet: () => Promise<void>;
  fundWithFriendbot: () => Promise<void>;
  refreshBalance: () => Promise<void>;
  signTransactionXdr: (
    xdr: string,
    networkPassphrase?: string
  ) => Promise<string>;
  executeContractCall: (
    params: Record<string, unknown>
  ) => Promise<ExecuteTxResult>;
  disconnect: () => void;
}

const WalletContext = createContext<StellarWalletState>({
  publicKey: null,
  walletName: null,
  walletMode: null,
  canSign: false,
  xlmBalance: 0,
  usdcBalance: 0,
  funded: false,
  connecting: false,
  connectKitWallet: async () => {},
  createDemoWallet: async () => {},
  fundWithFriendbot: async () => {},
  refreshBalance: async () => {},
  signTransactionXdr: async () => {
    throw new Error("Wallet not connected");
  },
  executeContractCall: async () => {
    throw new Error("Wallet not connected");
  },
  disconnect: () => {},
});

export function useStellarWallet() {
  return useContext(WalletContext);
}

const STORAGE_PUB = "ngpay_stellar_pub";
const STORAGE_NAME = "ngpay_stellar_wallet";
const STORAGE_MODE = "ngpay_stellar_mode";
const STORAGE_DEMO_SECRET = "ngpay_stellar_testnet_demo_secret";

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletMode, setWalletMode] = useState<WalletMode>(null);
  const [demoSecret, setDemoSecret] = useState<string | null>(null);
  const [xlmBalance, setXlmBalance] = useState(0);
  const [usdcBalance, setUsdcBalance] = useState(0);
  const [funded, setFunded] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const refreshBalanceFor = useCallback(async (pub: string) => {
    try {
      const res = await fetch(
        `/api/wallet?publicKey=${encodeURIComponent(pub)}`
      );
      if (res.ok) {
        const d = await res.json();
        setXlmBalance(Number(d.xlm || 0));
        setUsdcBalance(Number(d.usdc || 0));
        setFunded(Boolean(d.funded));
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedPub = window.localStorage.getItem(STORAGE_PUB);
    const savedName = window.localStorage.getItem(STORAGE_NAME);
    const savedMode = window.localStorage.getItem(STORAGE_MODE) as WalletMode;
    const savedSecret = window.localStorage.getItem(STORAGE_DEMO_SECRET);

    if (savedPub && savedPub.startsWith("G")) {
      setPublicKey(savedPub);
      setWalletName(savedName || "Stellar Wallet");
      if (savedMode === "demo" && savedSecret?.startsWith("S")) {
        setWalletMode("demo");
        setDemoSecret(savedSecret);
      } else if (savedMode === "kit") {
        setWalletMode("kit");
      } else {
        setWalletMode(savedSecret?.startsWith("S") ? "demo" : "kit");
        if (savedSecret?.startsWith("S")) setDemoSecret(savedSecret);
      }
      refreshBalanceFor(savedPub);
    }
  }, [refreshBalanceFor]);

  const ensureKitInitialized = useCallback(async () => {
    const [{ StellarWalletsKit, Networks }, { defaultModules }] =
      await Promise.all([
        import("@creit.tech/stellar-wallets-kit"),
        import("@creit.tech/stellar-wallets-kit/modules/utils"),
      ]);

    if (!(window as unknown as { __ngpaySwkInit?: boolean }).__ngpaySwkInit) {
      StellarWalletsKit.init({
        network: Networks.TESTNET,
        modules: defaultModules(),
      });
      (window as unknown as { __ngpaySwkInit?: boolean }).__ngpaySwkInit = true;
    }
    return StellarWalletsKit;
  }, []);

  const connectKitWallet = useCallback(async () => {
    setConnecting(true);
    try {
      const StellarWalletsKit = await ensureKitInitialized();
      const { address } = await StellarWalletsKit.authModal();
      const name =
        StellarWalletsKit.selectedModule?.productName || "Stellar Wallet";
      if (address) {
        setPublicKey(address);
        setWalletName(name);
        setWalletMode("kit");
        setDemoSecret(null);
        window.localStorage.setItem(STORAGE_PUB, address);
        window.localStorage.setItem(STORAGE_NAME, name);
        window.localStorage.setItem(STORAGE_MODE, "kit");
        window.localStorage.removeItem(STORAGE_DEMO_SECRET);
        await refreshBalanceFor(address);
      }
    } catch {
      // User closed modal or no extension installed
    } finally {
      setConnecting(false);
    }
  }, [ensureKitInitialized, refreshBalanceFor]);

  const createDemoWallet = useCallback(async () => {
    setConnecting(true);
    try {
      const res = await fetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ createDemo: true }),
      });
      const d = await res.json();
      if (res.ok && d.publicKey) {
        setPublicKey(d.publicKey);
        setWalletName("Testnet Signer");
        setWalletMode("demo");
        setDemoSecret(d.testnetSecret || null);
        setXlmBalance(Number(d.xlm || 0));
        setUsdcBalance(Number(d.usdc || 0));
        setFunded(Boolean(d.funded));
        window.localStorage.setItem(STORAGE_PUB, d.publicKey);
        window.localStorage.setItem(STORAGE_NAME, "Testnet Signer");
        window.localStorage.setItem(STORAGE_MODE, "demo");
        if (d.testnetSecret) {
          window.localStorage.setItem(STORAGE_DEMO_SECRET, d.testnetSecret);
        }
      }
    } finally {
      setConnecting(false);
    }
  }, []);

  const fundWithFriendbot = useCallback(async () => {
    if (!publicKey) return;
    setConnecting(true);
    try {
      const res = await fetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicKey }),
      });
      if (res.ok) {
        await refreshBalanceFor(publicKey);
      }
    } finally {
      setConnecting(false);
    }
  }, [publicKey, refreshBalanceFor]);

  const refreshBalance = useCallback(async () => {
    if (publicKey) await refreshBalanceFor(publicKey);
  }, [publicKey, refreshBalanceFor]);

  const signTransactionXdr = useCallback(
    async (
      txXdr: string,
      networkPassphrase = STELLAR_CONFIG.networkPassphrase
    ): Promise<string> => {
      if (!publicKey) {
        throw new Error("Connect a Stellar wallet or Testnet Signer first.");
      }

      if (walletMode === "demo" && demoSecret) {
        const { Keypair, TransactionBuilder } = await import(
          "@stellar/stellar-sdk"
        );
        const kp = Keypair.fromSecret(demoSecret);
        const tx = TransactionBuilder.fromXDR(txXdr, networkPassphrase);
        tx.sign(kp);
        return tx.toXDR();
      }

      const StellarWalletsKit = await ensureKitInitialized();
      const { signedTxXdr } = await StellarWalletsKit.signTransaction(txXdr, {
        networkPassphrase,
        address: publicKey,
      });
      return signedTxXdr;
    },
    [demoSecret, ensureKitInitialized, publicKey, walletMode]
  );

  const executeContractCall = useCallback(
    async (params: Record<string, unknown>): Promise<ExecuteTxResult> => {
      if (!publicKey) {
        throw new Error(
          "Connect Freighter/xBull or click 1-Click Testnet Signer first."
        );
      }

      const prepRes = await fetch("/api/tx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepare",
          params: {
            ...params,
            sourcePublicKey: publicKey,
          },
        }),
      });
      const prepData = await prepRes.json();
      if (!prepRes.ok || !prepData.xdr) {
        throw new Error(prepData?.error || "Failed to simulate transaction");
      }

      const signedXdr = await signTransactionXdr(
        prepData.xdr,
        prepData.networkPassphrase
      );

      const submitRes = await fetch("/api/tx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit", signedXdr }),
      });
      const submitData = await submitRes.json();
      if (!submitRes.ok) {
        throw new Error(submitData?.error || "Transaction submission failed");
      }

      await refreshBalanceFor(publicKey);
      return {
        hash: submitData.hash,
        explorerUrl: submitData.explorerUrl,
        returnValue: submitData.returnValue,
      };
    },
    [publicKey, refreshBalanceFor, signTransactionXdr]
  );

  const disconnect = useCallback(() => {
    setPublicKey(null);
    setWalletName(null);
    setWalletMode(null);
    setDemoSecret(null);
    setXlmBalance(0);
    setUsdcBalance(0);
    setFunded(false);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_PUB);
      window.localStorage.removeItem(STORAGE_NAME);
      window.localStorage.removeItem(STORAGE_MODE);
      window.localStorage.removeItem(STORAGE_DEMO_SECRET);
    }
  }, []);

  const canSign = Boolean(
    publicKey && (walletMode === "kit" || (walletMode === "demo" && demoSecret))
  );

  const value = useMemo<StellarWalletState>(
    () => ({
      publicKey,
      walletName,
      walletMode,
      canSign,
      xlmBalance,
      usdcBalance,
      funded,
      connecting,
      connectKitWallet,
      createDemoWallet,
      fundWithFriendbot,
      refreshBalance,
      signTransactionXdr,
      executeContractCall,
      disconnect,
    }),
    [
      publicKey,
      walletName,
      walletMode,
      canSign,
      xlmBalance,
      usdcBalance,
      funded,
      connecting,
      connectKitWallet,
      createDemoWallet,
      fundWithFriendbot,
      refreshBalance,
      signTransactionXdr,
      executeContractCall,
      disconnect,
    ]
  );

  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  );
}
