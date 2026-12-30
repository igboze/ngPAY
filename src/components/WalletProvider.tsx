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
export type SupportedWalletId =
  | "varial"
  | "lobstr"
  | "xbull"
  | "albedo"
  | "rabet"
  | "hana";

export interface WalletOptionInfo {
  id: SupportedWalletId;
  name: string;
  subtitle: string;
  installUrl: string;
  available: boolean;
  webBased?: boolean;
}

export interface ExecuteTxResult {
  hash: string;
  explorerUrl: string;
  returnValue: unknown;
}

export interface StellarWalletState {
  publicKey: string | null;
  walletName: string | null;
  walletId: SupportedWalletId | null;
  walletMode: WalletMode;
  canSign: boolean;
  xlmBalance: number;
  usdcBalance: number;
  funded: boolean;
  balanceLoaded: boolean;
  connecting: boolean;
  walletError: string | null;
  walletModalOpen: boolean;
  walletOptions: WalletOptionInfo[];
  openWalletModal: () => void;
  closeWalletModal: () => void;
  connectKitWallet: () => Promise<void>;
  connectWalletById: (id: SupportedWalletId) => Promise<void>;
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
  previewContractFee: (
    params: Record<string, unknown>
  ) => Promise<{ ok: boolean; feeXlm?: number; error?: string }>;
  disconnect: () => void;
}

const DEFAULT_WALLET_OPTIONS: WalletOptionInfo[] = [
  {
    id: "varial",
    name: "Freighter / Varial",
    subtitle: "Official Stellar browser extension",
    installUrl: "https://www.freighter.app/",
    available: false,
  },
  {
    id: "lobstr",
    name: "LOBSTR Signer",
    subtitle: "Browser extension for LOBSTR accounts",
    installUrl: "https://lobstr.co/",
    available: false,
  },
  {
    id: "xbull",
    name: "xBull Wallet",
    subtitle: "Extension or web connect",
    installUrl: "https://xbull.app/",
    available: true,
    webBased: true,
  },
  {
    id: "albedo",
    name: "Albedo",
    subtitle: "No extension needed — signs in browser tab",
    installUrl: "https://albedo.link/",
    available: true,
    webBased: true,
  },
  {
    id: "rabet",
    name: "Rabet",
    subtitle: "Stellar browser wallet",
    installUrl: "https://rabet.io/",
    available: false,
  },
  {
    id: "hana",
    name: "Hana Wallet",
    subtitle: "Multi-network browser extension",
    installUrl: "https://hanawallet.io/",
    available: false,
  },
];

const WalletContext = createContext<StellarWalletState>({
  publicKey: null,
  walletName: null,
  walletId: null,
  walletMode: null,
  canSign: false,
  xlmBalance: 0,
  usdcBalance: 0,
  funded: false,
  balanceLoaded: false,
  connecting: false,
  walletError: null,
  walletModalOpen: false,
  walletOptions: DEFAULT_WALLET_OPTIONS,
  openWalletModal: () => {},
  closeWalletModal: () => {},
  connectKitWallet: async () => {},
  connectWalletById: async () => {},
  createDemoWallet: async () => {},
  fundWithFriendbot: async () => {},
  refreshBalance: async () => {},
  signTransactionXdr: async () => {
    throw new Error("Wallet not connected");
  },
  executeContractCall: async () => {
    throw new Error("Wallet not connected");
  },
  previewContractFee: async () => ({ ok: false }),
  disconnect: () => {},
});

export function useStellarWallet() {
  return useContext(WalletContext);
}

const STORAGE_PUB = "ngpay_stellar_pub";
const STORAGE_NAME = "ngpay_stellar_wallet";
const STORAGE_MODE = "ngpay_stellar_mode";
const STORAGE_WALLET_ID = "ngpay_stellar_wallet_id";
/**
 * Custody invariant (see docs/threat-model.md): the demo secret is
 * TESTNET-ONLY and SESSION-SCOPED. It lives in sessionStorage (cleared when
 * the tab/browser session ends), never in localStorage. Public key / wallet
 * name / mode are not secret and may persist in localStorage. Older builds
 * persisted the demo secret in localStorage under this same key; on load we
 * migrate it into sessionStorage and delete the localStorage copy.
 */
const STORAGE_DEMO_SECRET = "ngpay_stellar_testnet_demo_secret";
export const DEMO_WALLET_LABEL = "Testnet Demo Wallet (session only)";

interface NormalizedWalletAdapter {
  isAvailable: () => Promise<boolean>;
  getAddress: () => Promise<{ address: string }>;
  signTransaction: (
    xdr: string,
    opts?: { networkPassphrase?: string; address?: string }
  ) => Promise<{ signedTxXdr: string }>;
}

async function loadWalletAdapter(
  id: SupportedWalletId
): Promise<NormalizedWalletAdapter> {
  switch (id) {
    case "varial": {
      const { VarialModule } = await import(
        "@creit.tech/stellar-wallets-kit/modules/varial"
      );
      const mod = new VarialModule();
      return {
        isAvailable: () => mod.isAvailable(),
        getAddress: () => mod.getAddress({}),
        signTransaction: (xdr, opts) => mod.signTransaction(xdr, opts),
      };
    }
    case "lobstr": {
      const { LobstrModule } = await import(
        "@creit.tech/stellar-wallets-kit/modules/lobstr"
      );
      return new LobstrModule();
    }
    case "xbull": {
      const { xBullModule } = await import(
        "@creit.tech/stellar-wallets-kit/modules/xbull"
      );
      return new xBullModule();
    }
    case "rabet": {
      const { RabetModule } = await import(
        "@creit.tech/stellar-wallets-kit/modules/rabet"
      );
      return new RabetModule();
    }
    case "hana": {
      const { HanaModule } = await import(
        "@creit.tech/stellar-wallets-kit/modules/hana"
      );
      return new HanaModule();
    }
    case "albedo": {
      // Handle both ESM & CJS default export shapes safely under Vite 8 + Next.js
      const mod = (await import("@albedo-link/intent")) as unknown as {
        default?: {
          publicKey?: (opts: Record<string, unknown>) => Promise<{ pubkey: string }>;
          tx?: (opts: Record<string, unknown>) => Promise<{ signed_envelope_xdr: string }>;
          default?: {
            publicKey?: (opts: Record<string, unknown>) => Promise<{ pubkey: string }>;
            tx?: (opts: Record<string, unknown>) => Promise<{ signed_envelope_xdr: string }>;
          };
        };
        publicKey?: (opts: Record<string, unknown>) => Promise<{ pubkey: string }>;
        tx?: (opts: Record<string, unknown>) => Promise<{ signed_envelope_xdr: string }>;
      };
      const albedo = mod.default?.default ?? mod.default ?? mod;
      return {
        isAvailable: async () => true,
        getAddress: async () => {
          if (!albedo?.publicKey) {
            throw new Error("Albedo intent bridge failed to initialize.");
          }
          const res = await albedo.publicKey({});
          return { address: res.pubkey };
        },
        signTransaction: async (xdr, opts) => {
          if (!albedo?.tx) {
            throw new Error("Albedo signing bridge failed to initialize.");
          }
          const network =
            opts?.networkPassphrase?.includes("Public Global")
              ? "public"
              : "testnet";
          const res = await albedo.tx({
            xdr,
            pubkey: opts?.address,
            network,
          });
          return { signedTxXdr: res.signed_envelope_xdr };
        },
      };
    }
  }
}

function extractWalletError(err: unknown): string {
  if (!err) return "Wallet connection cancelled.";
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return "Wallet request was declined or unavailable.";
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletId, setWalletId] = useState<SupportedWalletId | null>(null);
  const [walletMode, setWalletMode] = useState<WalletMode>(null);
  const [demoSecret, setDemoSecret] = useState<string | null>(null);
  const [xlmBalance, setXlmBalance] = useState(0);
  const [usdcBalance, setUsdcBalance] = useState(0);
  const [funded, setFunded] = useState(false);
  const [balanceLoaded, setBalanceLoaded] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [walletOptions, setWalletOptions] = useState<WalletOptionInfo[]>(
    DEFAULT_WALLET_OPTIONS
  );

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
        setBalanceLoaded(true);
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
    const savedWalletId = window.localStorage.getItem(
      STORAGE_WALLET_ID
    ) as SupportedWalletId | null;

    // Migrate/clear any legacy localStorage demo secret: move it into
    // sessionStorage for this session only, then delete the durable copy.
    const legacySecret = window.localStorage.getItem(STORAGE_DEMO_SECRET);
    if (legacySecret) {
      if (!window.sessionStorage.getItem(STORAGE_DEMO_SECRET)) {
        window.sessionStorage.setItem(STORAGE_DEMO_SECRET, legacySecret);
      }
      window.localStorage.removeItem(STORAGE_DEMO_SECRET);
    }
    const savedSecret = window.sessionStorage.getItem(STORAGE_DEMO_SECRET);

    if (savedPub && savedPub.startsWith("G")) {
      if (savedMode === "demo" && !savedSecret?.startsWith("S")) {
        // Demo wallet was session-scoped and the session ended: the secret
        // is gone by design. Do not resurrect a sign-less demo identity or
        // silently fall through to an extension wallet for that address.
        window.localStorage.removeItem(STORAGE_PUB);
        window.localStorage.removeItem(STORAGE_NAME);
        window.localStorage.removeItem(STORAGE_MODE);
        window.localStorage.removeItem(STORAGE_WALLET_ID);
        setWalletError(
          "Your Testnet demo wallet was session-only and has expired. Create a new demo wallet or connect your Stellar wallet — demo wallets never hold real funds."
        );
        return;
      }
      setPublicKey(savedPub);
      setWalletName(
        savedMode === "demo" ? DEMO_WALLET_LABEL : savedName || "Stellar Wallet"
      );
      if (savedMode === "demo") {
        setWalletMode("demo");
        setDemoSecret(savedSecret);
        setWalletId(null);
      } else {
        setWalletMode("kit");
        // Default legacy stored sessions without walletId to Freighter/Varial so signing still attempts cleanly
        setWalletId(savedWalletId || "varial");
      }
      refreshBalanceFor(savedPub);
    }
  }, [refreshBalanceFor]);

  const probeInstalledWallets = useCallback(async () => {
    const checks = await Promise.all(
      DEFAULT_WALLET_OPTIONS.map(async (opt) => {
        if (opt.webBased) return { ...opt, available: true };
        try {
          const adapter = await loadWalletAdapter(opt.id);
          const timer = new Promise<boolean>((r) =>
            setTimeout(() => r(false), 900)
          );
          const available = await Promise.race([
            adapter.isAvailable().catch(() => false),
            timer,
          ]);
          return { ...opt, available };
        } catch {
          return { ...opt, available: false };
        }
      })
    );
    setWalletOptions(checks);
  }, []);

  const openWalletModal = useCallback(() => {
    setWalletError(null);
    setWalletModalOpen(true);
    probeInstalledWallets();
  }, [probeInstalledWallets]);

  const closeWalletModal = useCallback(() => {
    setWalletModalOpen(false);
    setWalletError(null);
  }, []);

  const connectKitWallet = useCallback(async () => {
    openWalletModal();
  }, [openWalletModal]);

  const connectWalletById = useCallback(
    async (id: SupportedWalletId) => {
      setConnecting(true);
      setWalletError(null);
      try {
        const option = DEFAULT_WALLET_OPTIONS.find((w) => w.id === id);
        const adapter = await loadWalletAdapter(id);
        const avail = await adapter.isAvailable().catch(() => false);
        if (!avail && !option?.webBased) {
          throw new Error(
            `${option?.name || id} extension was not detected in this browser. Install it or use Albedo / Free Testnet Wallet below.`
          );
        }

        const { address } = await adapter.getAddress();
        if (!address || !address.startsWith("G")) {
          throw new Error("Wallet did not return a valid Stellar G... address.");
        }

        const displayName = option?.name || "Stellar Wallet";
        setPublicKey(address);
        setWalletName(displayName);
        setWalletId(id);
        setWalletMode("kit");
        setDemoSecret(null);
        setBalanceLoaded(false);

        window.localStorage.setItem(STORAGE_PUB, address);
        window.localStorage.setItem(STORAGE_NAME, displayName);
        window.localStorage.setItem(STORAGE_MODE, "kit");
        window.localStorage.setItem(STORAGE_WALLET_ID, id);
        window.localStorage.removeItem(STORAGE_DEMO_SECRET);
        window.sessionStorage.removeItem(STORAGE_DEMO_SECRET);

        setWalletModalOpen(false);

        // If connecting a brand-new 0 XLM Testnet wallet, auto-activate it via Friendbot seamlessly
        const balRes = await fetch(
          `/api/wallet?publicKey=${encodeURIComponent(address)}`
        );
        if (balRes.ok) {
          const balData = await balRes.json();
          if (!balData.funded) {
            await fetch("/api/wallet", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ publicKey: address }),
            }).catch(() => {});
          }
        }
        await refreshBalanceFor(address);
      } catch (err) {
        setWalletError(extractWalletError(err));
      } finally {
        setConnecting(false);
      }
    },
    [refreshBalanceFor]
  );

  const createDemoWallet = useCallback(async () => {
    setConnecting(true);
    setWalletError(null);
    try {
      if (!STELLAR_CONFIG.isTestnet) {
        throw new Error(
          "Demo wallets are Stellar Testnet-only and are disabled on mainnet. Connect your Stellar wallet instead."
        );
      }
      // Generate the demo keypair IN THE BROWSER so the secret never
      // transits or is seen by the server. The server is only asked to
      // Friendbot-fund the public key. Secret -> sessionStorage only.
      const { Keypair } = await import("@stellar/stellar-sdk");
      const kp = Keypair.random();
      const publicKey = kp.publicKey();
      const secret = kp.secret();

      setPublicKey(publicKey);
      setWalletName(DEMO_WALLET_LABEL);
      setWalletId(null);
      setWalletMode("demo");
      setDemoSecret(secret);
      setBalanceLoaded(false);

      window.localStorage.setItem(STORAGE_PUB, publicKey);
      window.localStorage.setItem(STORAGE_NAME, DEMO_WALLET_LABEL);
      window.localStorage.setItem(STORAGE_MODE, "demo");
      window.localStorage.removeItem(STORAGE_WALLET_ID);
      window.localStorage.removeItem(STORAGE_DEMO_SECRET);
      window.sessionStorage.setItem(STORAGE_DEMO_SECRET, secret);
      setWalletModalOpen(false);

      // Friendbot-fund the (public) address; failure just leaves an
      // unfunded session wallet the user can retry funding for.
      await fetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicKey }),
      }).catch(() => {});
      await refreshBalanceFor(publicKey);
    } catch (err) {
      setWalletError(extractWalletError(err));
    } finally {
      setConnecting(false);
    }
  }, [refreshBalanceFor]);

  const fundWithFriendbot = useCallback(async () => {
    if (!publicKey) return;
    setConnecting(true);
    setWalletError(null);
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
        throw new Error("Connect a Stellar wallet first.");
      }

      if (walletMode === "demo") {
        if (!demoSecret) {
          throw new Error(
            "This Testnet demo wallet was session-only and its key is gone. Create a new demo wallet or connect your Stellar wallet."
          );
        }
        if (
          !STELLAR_CONFIG.isTestnet ||
          networkPassphrase.includes("Public Global")
        ) {
          throw new Error(
            "Demo wallet signing is Stellar Testnet-only and refuses mainnet transactions."
          );
        }
        const { Keypair, TransactionBuilder } = await import(
          "@stellar/stellar-sdk"
        );
        const kp = Keypair.fromSecret(demoSecret);
        const tx = TransactionBuilder.fromXDR(txXdr, networkPassphrase);
        tx.sign(kp);
        return tx.toXDR();
      }

      const activeId: SupportedWalletId = walletId || "varial";
      const adapter = await loadWalletAdapter(activeId);
      const { signedTxXdr } = await adapter.signTransaction(txXdr, {
        networkPassphrase,
        address: publicKey,
      });
      if (!signedTxXdr) {
        throw new Error("Wallet did not return a signed transaction.");
      }
      return signedTxXdr;
    },
    [demoSecret, publicKey, walletId, walletMode]
  );

  const executeContractCall = useCallback(
    async (params: Record<string, unknown>): Promise<ExecuteTxResult> => {
      if (!publicKey) {
        throw new Error("Connect a Stellar wallet first.");
      }

      // Server-side `prepare` auto-activates unfunded 0 XLM Testnet wallets via Friendbot seamlessly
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
        throw new Error(prepData?.error || "Failed to prepare transaction.");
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
        throw new Error(submitData?.error || "Transaction submission failed.");
      }

      await refreshBalanceFor(publicKey);
      return {
        hash: submitData.hash,
        explorerUrl: submitData.explorerUrl,
        returnValue: submitData.returnValue,
      };
    },
    [balanceLoaded, funded, publicKey, refreshBalanceFor, signTransactionXdr]
  );

  const previewContractFee = useCallback(
    async (
      params: Record<string, unknown>
    ): Promise<{ ok: boolean; feeXlm?: number; error?: string }> => {
      if (!publicKey) return { ok: false, error: "Wallet not connected" };
      try {
        const res = await fetch("/api/tx", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "prepare",
            params: { ...params, sourcePublicKey: publicKey },
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.xdr) {
          return { ok: false, error: data?.error || "Simulation could not run" };
        }
        const feeStroops = Number(data.feeStroops || 1000);
        return {
          ok: true,
          feeXlm: feeStroops / 10_000_000,
        };
      } catch {
        return { ok: false, error: "Simulation preview unavailable" };
      }
    },
    [publicKey]
  );

  const disconnect = useCallback(() => {
    setPublicKey(null);
    setWalletName(null);
    setWalletId(null);
    setWalletMode(null);
    setDemoSecret(null);
    setXlmBalance(0);
    setUsdcBalance(0);
    setFunded(false);
    setBalanceLoaded(false);
    setWalletError(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_PUB);
      window.localStorage.removeItem(STORAGE_NAME);
      window.localStorage.removeItem(STORAGE_MODE);
      window.localStorage.removeItem(STORAGE_WALLET_ID);
      window.localStorage.removeItem(STORAGE_DEMO_SECRET);
      window.sessionStorage.removeItem(STORAGE_DEMO_SECRET);
    }
  }, []);

  const canSign = Boolean(
    publicKey && (walletMode === "kit" || (walletMode === "demo" && demoSecret))
  );

  const value = useMemo<StellarWalletState>(
    () => ({
      publicKey,
      walletName,
      walletId,
      walletMode,
      canSign,
      xlmBalance,
      usdcBalance,
      funded,
      balanceLoaded,
      connecting,
      walletError,
      walletModalOpen,
      walletOptions,
      openWalletModal,
      closeWalletModal,
      connectKitWallet,
      connectWalletById,
      createDemoWallet,
      fundWithFriendbot,
      refreshBalance,
      signTransactionXdr,
      executeContractCall,
      previewContractFee,
      disconnect,
    }),
    [
      publicKey,
      walletName,
      walletId,
      walletMode,
      canSign,
      xlmBalance,
      usdcBalance,
      funded,
      balanceLoaded,
      connecting,
      walletError,
      walletModalOpen,
      walletOptions,
      openWalletModal,
      closeWalletModal,
      connectKitWallet,
      connectWalletById,
      createDemoWallet,
      fundWithFriendbot,
      refreshBalance,
      signTransactionXdr,
      executeContractCall,
      previewContractFee,
      disconnect,
    ]
  );

  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  );
}
