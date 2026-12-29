"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";

interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramWebAppApi {
  initData?: string;
  initDataUnsafe?: { user?: TgUser; start_param?: string };
  platform?: string;
  colorScheme?: "light" | "dark";
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy") => void;
    notificationOccurred?: (type: "success" | "warning" | "error") => void;
  };
  BackButton?: {
    show?: () => void;
    hide?: () => void;
    onClick?: (cb: () => void) => void;
    offClick?: (cb: () => void) => void;
  };
}

export interface TelegramContextState {
  isTelegram: boolean;
  tgUser: TgUser | null;
  platform: string | null;
  haptic: (type?: "light" | "medium" | "success" | "error") => void;
  openExternalUrl: (url: string) => void;
}

const TelegramContext = createContext<TelegramContextState>({
  isTelegram: false,
  tgUser: null,
  platform: null,
  haptic: () => {},
  openExternalUrl: (url) => {
    if (typeof window !== "undefined") window.open(url, "_blank", "noopener");
  },
});

export function useTelegram() {
  return useContext(TelegramContext);
}

export function TelegramProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isTelegram, setIsTelegram] = useState(false);
  const [tgUser, setTgUser] = useState<TgUser | null>(null);
  const [platform, setPlatform] = useState<string | null>(null);

  const getWebApp = (): TelegramWebAppApi | null => {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {
      Telegram?: { WebApp?: TelegramWebAppApi };
    };
    return w.Telegram?.WebApp || null;
  };

  useEffect(() => {
    const init = () => {
      const wa = getWebApp();
      if (!wa) return;
      const inTg = Boolean(
        wa.initData || wa.initDataUnsafe?.user || (wa.platform && wa.platform !== "unknown")
      );
      if (!inTg) return;

      setIsTelegram(true);
      setTgUser(wa.initDataUnsafe?.user || null);
      setPlatform(wa.platform || "telegram");

      try {
        wa.ready?.();
        wa.expand?.();
        wa.setHeaderColor?.("#050908");
        wa.setBackgroundColor?.("#050908");
      } catch {
        // ignore older Telegram clients
      }

      // Deep-link support via Telegram startapp param (e.g. ?tgWebAppStartParam=pay_1001)
      const startParam = wa.initDataUnsafe?.start_param;
      if (startParam && pathname === "/") {
        if (startParam.startsWith("pay_")) {
          router.replace(`/pay/${startParam.slice(4)}`);
        } else if (["links", "vault", "rails", "telegram"].includes(startParam)) {
          router.replace(`/${startParam}`);
        }
      }
    };

    init();
    const timer = setTimeout(init, 600);
    return () => clearTimeout(timer);
  }, [pathname, router]);

  // Wire native Telegram BackButton on nested pages
  useEffect(() => {
    if (!isTelegram) return;
    const wa = getWebApp();
    if (!wa?.BackButton) return;

    const handleBack = () => router.back();
    if (pathname !== "/") {
      wa.BackButton.show?.();
      wa.BackButton.onClick?.(handleBack);
    } else {
      wa.BackButton.hide?.();
    }
    return () => {
      wa.BackButton?.offClick?.(handleBack);
    };
  }, [isTelegram, pathname, router]);

  const haptic = useCallback(
    (type: "light" | "medium" | "success" | "error" = "light") => {
      if (!isTelegram) return;
      const wa = getWebApp();
      if (!wa?.HapticFeedback) return;
      if (type === "success" || type === "error") {
        wa.HapticFeedback.notificationOccurred?.(type);
      } else {
        wa.HapticFeedback.impactOccurred?.(type);
      }
    },
    [isTelegram]
  );

  const openExternalUrl = useCallback((url: string) => {
    const wa = getWebApp();
    if (wa?.openLink && isTelegram) {
      wa.openLink(url);
    } else if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }, [isTelegram]);

  const value = useMemo(
    () => ({ isTelegram, tgUser, platform, haptic, openExternalUrl }),
    [isTelegram, tgUser, platform, haptic, openExternalUrl]
  );

  return (
    <TelegramContext.Provider value={value}>{children}</TelegramContext.Provider>
  );
}
