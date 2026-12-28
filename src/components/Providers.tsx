"use client";

import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import {
  toSolanaWalletConnectors,
  useWallets as useSolanaWallets,
  useSignTransaction,
} from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";

export interface NgpayAuthContextValue {
  ready: boolean;
  authenticated: boolean;
  privyEnabled: boolean;
  email: string | null;
  solanaAddress: string | null;
  login: () => void;
  logout: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  signSolanaTxBase64: (base64Tx: string) => Promise<string>;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const NgpayAuthContext = createContext<NgpayAuthContextValue>({
  ready: true,
  authenticated: false,
  privyEnabled: false,
  email: null,
  solanaAddress: null,
  login: () => {},
  logout: async () => {},
  getAccessToken: async () => null,
  signSolanaTxBase64: async () => {
    throw new Error("Wallet not connected");
  },
  apiFetch: (input, init) => fetch(input, init),
});

export function useNgpayAuth() {
  return useContext(NgpayAuthContext);
}

function getReferralSource(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const ref = params.get("ref");
  if (ref) {
    window.localStorage.setItem("ngpay_ref", ref);
    return ref;
  }
  return window.localStorage.getItem("ngpay_ref");
}

function PrivyAuthBridge({ children }: { children: React.ReactNode }) {
  const { ready, authenticated, user, login, logout, getAccessToken } = usePrivy();
  const { wallets } = useSolanaWallets();
  const { signTransaction } = useSignTransaction();

  const solanaWallet = wallets[0] ?? null;
  const solanaAddress = useMemo(() => {
    if (solanaWallet?.address) return solanaWallet.address;
    const linked = user?.linkedAccounts?.find(
      (a) => a.type === "wallet" && "chainType" in a && a.chainType === "solana"
    );
    return linked && "address" in linked ? linked.address : null;
  }, [solanaWallet, user]);

  const email = user?.email?.address ?? null;

  const value = useMemo<NgpayAuthContextValue>(
    () => ({
      ready,
      authenticated,
      privyEnabled: true,
      email,
      solanaAddress,
      login: () => login(),
      logout: async () => {
        await logout();
      },
      getAccessToken: async () => {
        try {
          return await getAccessToken();
        } catch {
          return null;
        }
      },
      signSolanaTxBase64: async (base64Tx: string) => {
        if (!solanaWallet) {
          throw new Error(
            "No active Solana wallet found. Sign in with Privy or connect Phantom/Solflare."
          );
        }
        const bytes = Uint8Array.from(atob(base64Tx), (c) => c.charCodeAt(0));
        const res = await signTransaction({
          transaction: bytes,
          wallet: solanaWallet,
        });
        let binary = "";
        for (let i = 0; i < res.signedTransaction.length; i++) {
          binary += String.fromCharCode(res.signedTransaction[i]);
        }
        return btoa(binary);
      },
      apiFetch: async (input: string, init?: RequestInit) => {
        const token = await getAccessToken().catch(() => null);
        const headers = new Headers(init?.headers || {});
        if (token) headers.set("Authorization", `Bearer ${token}`);
        if (solanaAddress) headers.set("x-solana-address", solanaAddress);
        const ref = getReferralSource();
        if (ref) headers.set("x-referral-source", ref);
        if (init?.body && !headers.has("Content-Type")) {
          headers.set("Content-Type", "application/json");
        }
        return fetch(input, { ...init, headers });
      },
    }),
    [ready, authenticated, email, solanaAddress, login, logout, getAccessToken, solanaWallet, signTransaction]
  );

  return (
    <NgpayAuthContext.Provider value={value}>
      {children}
    </NgpayAuthContext.Provider>
  );
}

function LocalPreviewAuthBridge({ children }: { children: React.ReactNode }) {
  const [signedIn, setSignedIn] = useState(true);

  useEffect(() => {
    getReferralSource();
  }, []);

  const value = useMemo<NgpayAuthContextValue>(
    () => ({
      ready: true,
      authenticated: signedIn,
      privyEnabled: false,
      email: signedIn ? "builder@ngpay.app" : null,
      solanaAddress: signedIn
        ? "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM"
        : null,
      login: () => setSignedIn(true),
      logout: async () => setSignedIn(false),
      getAccessToken: async () => null,
      signSolanaTxBase64: async () => {
        throw new Error(
          "Configure NEXT_PUBLIC_PRIVY_APP_ID in .env to sign live Solana transactions with Privy or Phantom."
        );
      },
      apiFetch: async (input: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers || {});
        headers.set("x-ngpay-dev-user", "did:privy:ngpay_local_demo");
        const ref = getReferralSource();
        if (ref) headers.set("x-referral-source", ref);
        if (init?.body && !headers.has("Content-Type")) {
          headers.set("Content-Type", "application/json");
        }
        return fetch(input, { ...init, headers });
      },
    }),
    [signedIn]
  );

  return (
    <NgpayAuthContext.Provider value={value}>
      {children}
    </NgpayAuthContext.Provider>
  );
}

const solanaConnectors = toSolanaWalletConnectors({
  shouldAutoConnect: true,
});

export function Providers({ children }: { children: React.ReactNode }) {
  const privyAppId = (process.env.NEXT_PUBLIC_PRIVY_APP_ID || "").trim();
  const rpcUrl =
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  const wsUrl = rpcUrl.replace(/^https:/, "wss:").replace(/^http:/, "ws:");

  if (!privyAppId) {
    return <LocalPreviewAuthBridge>{children}</LocalPreviewAuthBridge>;
  }

  return (
    <PrivyProvider
      appId={privyAppId}
      config={{
        appearance: {
          theme: "dark",
          accentColor: "#10B981",
          logo: "/icon.svg",
          walletChainType: "solana-only",
        },
        loginMethods: ["email", "wallet", "google"],
        embeddedWallets: {
          solana: {
            createOnLogin: "users-without-wallets",
          },
        },
        externalWallets: {
          solana: {
            connectors: solanaConnectors,
          },
        },
        solana: {
          rpcs: {
            "solana:mainnet": {
              rpc: createSolanaRpc(rpcUrl),
              rpcSubscriptions: createSolanaRpcSubscriptions(wsUrl),
            },
          },
        },
      }}
    >
      <PrivyAuthBridge>{children}</PrivyAuthBridge>
    </PrivyProvider>
  );
}
