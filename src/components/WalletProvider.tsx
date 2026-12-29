"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export interface StellarWalletState {
  publicKey: string | null;
  walletName: string | null;
  xlmBalance: number;
  usdcBalance: number;
  funded: boolean;
  connecting: boolean;
  connectKitWallet: () => Promise<void>;
  createDemoWallet: () => Promise<void>;
  fundWithFriendbot: () => Promise<void>;
  refreshBalance: () => Promise<void>;
  disconnect: () => void;
}

const WalletContext = createContext<StellarWalletState>({
  publicKey: null,
  walletName: null,
  xlmBalance: 0,
  usdcBalance: 0,
  funded: false,
  connecting: false,
  connectKitWallet: async () => {},
  createDemoWallet: async () => {},
  fundWithFriendbot: async () => {},
  refreshBalance: async () => {},
  disconnect: () => {},
});

export function useStellarWallet() {
  return useContext(WalletContext);
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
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
    const savedPub = window.localStorage.getItem("ngpay_stellar_pub");
    const savedName = window.localStorage.getItem("ngpay_stellar_wallet");
    if (savedPub && savedPub.startsWith("G")) {
      setPublicKey(savedPub);
      setWalletName(savedName || "Stellar Wallet");
      refreshBalanceFor(savedPub);
    }
  }, [refreshBalanceFor]);

  const connectKitWallet = useCallback(async () => {
    setConnecting(true);
    try {
      const [{ StellarWalletsKit, Networks }, { defaultModules }] =
        await Promise.all([
          import("@creit.tech/stellar-wallets-kit"),
          import("@creit.tech/stellar-wallets-kit/modules/utils"),
        ]);

      if (
        !(window as unknown as { __ngpaySwkInit?: boolean }).__ngpaySwkInit
      ) {
        StellarWalletsKit.init({
          network: Networks.TESTNET,
          modules: defaultModules(),
        });
        (window as unknown as { __ngpaySwkInit?: boolean }).__ngpaySwkInit =
          true;
      }

      const { address } = await StellarWalletsKit.authModal();
      const name =
        StellarWalletsKit.selectedModule?.productName || "Stellar Wallet";
      if (address) {
        setPublicKey(address);
        setWalletName(name);
        window.localStorage.setItem("ngpay_stellar_pub", address);
        window.localStorage.setItem("ngpay_stellar_wallet", name);
        await refreshBalanceFor(address);
      }
    } catch {
      // User closed modal or no extension installed
    } finally {
      setConnecting(false);
    }
  }, [refreshBalanceFor]);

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
        setWalletName("Testnet Friendbot Demo");
        setXlmBalance(Number(d.xlm || 0));
        setUsdcBalance(Number(d.usdc || 0));
        setFunded(Boolean(d.funded));
        window.localStorage.setItem("ngpay_stellar_pub", d.publicKey);
        window.localStorage.setItem(
          "ngpay_stellar_wallet",
          "Testnet Friendbot Demo"
        );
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

  const disconnect = useCallback(() => {
    setPublicKey(null);
    setWalletName(null);
    setXlmBalance(0);
    setUsdcBalance(0);
    setFunded(false);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem("ngpay_stellar_pub");
      window.localStorage.removeItem("ngpay_stellar_wallet");
    }
  }, []);

  const value = useMemo<StellarWalletState>(
    () => ({
      publicKey,
      walletName,
      xlmBalance,
      usdcBalance,
      funded,
      connecting,
      connectKitWallet,
      createDemoWallet,
      fundWithFriendbot,
      refreshBalance,
      disconnect,
    }),
    [
      publicKey,
      walletName,
      xlmBalance,
      usdcBalance,
      funded,
      connecting,
      connectKitWallet,
      createDemoWallet,
      fundWithFriendbot,
      refreshBalance,
      disconnect,
    ]
  );

  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  );
}
