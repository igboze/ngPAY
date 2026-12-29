"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Download, Share, PlusSquare, X, Smartphone } from "lucide-react";
import { BrandMark } from "./BrandMark";
import { useTelegram } from "./TelegramProvider";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaContextState {
  isStandalone: boolean;
  isIos: boolean;
  canInstall: boolean;
  openInstallSheet: () => void;
}

const PwaContext = createContext<PwaContextState>({
  isStandalone: false,
  isIos: false,
  canInstall: false,
  openInstallSheet: () => {},
});

export function usePwa() {
  return useContext(PwaContext);
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const { isTelegram } = useTelegram();
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsStandalone(standalone);

    const ua = window.navigator.userAgent || "";
    const ios =
      /iPad|iPhone|iPod/.test(ua) &&
      !(window as unknown as { MSStream?: unknown }).MSStream;
    setIsIos(ios);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
      setSheetOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const openInstallSheet = useCallback(async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
        setSheetOpen(false);
      }
      return;
    }
    setSheetOpen(true);
  }, [deferredPrompt]);

  const canInstall = !isStandalone && !isTelegram;

  const value = useMemo(
    () => ({ isStandalone, isIos, canInstall, openInstallSheet }),
    [isStandalone, isIos, canInstall, openInstallSheet]
  );

  return (
    <PwaContext.Provider value={value}>
      {children}

      {sheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Install ngPAY Orbit Mobile App"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#0B1210] border-t sm:border border-white/[0.12] p-6 pb-8 sm:pb-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-white/15 mx-auto sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <BrandMark className="w-10 h-10 shrink-0" />
                <div>
                  <h2 className="font-extrabold text-base text-[#F3F7F5]">
                    Install ngPAY Orbit App
                  </h2>
                  <p className="text-xs text-[#9FB3AA]">
                    Full-screen mobile app experience on your Home Screen
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close install guide"
                className="p-2 rounded-xl bg-[#050908] border border-white/[0.08] text-[#9FB3AA] hover:text-[#F3F7F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIos ? (
              <ol className="space-y-3 text-xs text-[#F3F7F5]">
                <li className="flex items-center gap-3 rounded-xl bg-[#050908] border border-white/[0.08] p-3">
                  <Share className="w-4 h-4 text-[#10B981] shrink-0" />
                  <span>
                    1. Tap the <strong>Share</strong> icon in Safari&apos;s bottom
                    toolbar.
                  </span>
                </li>
                <li className="flex items-center gap-3 rounded-xl bg-[#050908] border border-white/[0.08] p-3">
                  <PlusSquare className="w-4 h-4 text-[#34D399] shrink-0" />
                  <span>
                    2. Scroll down and tap <strong>Add to Home Screen</strong>,
                    then tap <strong>Add</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-xs text-[#F3F7F5]">
                <li className="flex items-center gap-3 rounded-xl bg-[#050908] border border-white/[0.08] p-3">
                  <Smartphone className="w-4 h-4 text-[#10B981] shrink-0" />
                  <span>
                    1. Open your browser menu (<strong>⋮</strong> in Chrome or
                    Edge).
                  </span>
                </li>
                <li className="flex items-center gap-3 rounded-xl bg-[#050908] border border-white/[0.08] p-3">
                  <Download className="w-4 h-4 text-[#34D399] shrink-0" />
                  <span>
                    2. Tap <strong>Install app</strong> or{" "}
                    <strong>Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="w-full py-3 rounded-xl bg-[#10B981] hover:bg-[#34D399] text-[#050908] font-bold text-sm cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}
