import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { TelegramProvider } from "@/components/TelegramProvider";
import { WalletProvider } from "@/components/WalletProvider";
import { OrbitShell } from "@/components/OrbitShell";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "ngPAY Orbit — Africa-to-Global Programmable Dollar OS on Stellar",
  description:
    "Built on Stellar Protocol 30 'Bell' (Web + Telegram Bot + Mini App): CAP-84 W... Muxed Contract Payment & Auto-Split Router, Dual-Oracle NGN/USD Circuit Breaker (Reflector), Delegated Spending Vaults + CAP-87 Post-Quantum ML-DSA-65 Guardian, Circle CCTP & SEP-24 Anchors.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#050908",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${jakarta.variable} ${jetbrains.variable}`}>
      <body className="min-h-screen bg-[#050908] text-[#F3F7F5] antialiased selection:bg-emerald-500/30">
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="beforeInteractive"
        />
        <TelegramProvider>
          <WalletProvider>
            <OrbitShell>{children}</OrbitShell>
          </WalletProvider>
        </TelegramProvider>
      </body>
    </html>
  );
}
