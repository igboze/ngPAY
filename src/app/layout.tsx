import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { TelegramProvider } from "@/components/TelegramProvider";
import { PwaProvider } from "@/components/PwaManager";
import { WalletProvider } from "@/components/WalletProvider";
import { CurrencyProvider } from "@/components/CurrencyProvider";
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
  metadataBase: new URL("https://ngpay-orbit.igbozeigboze.workers.dev"),
  title: "ngPAY Orbit — Money That Routes Itself",
  description:
    "One link. Every destination. Africa-to-global programmable money on Stellar (Web App, Mobile PWA, and Telegram Bot + Mini App).",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    apple: [
      { url: "/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      { url: "/brand/app-icon.svg", type: "image/svg+xml" },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "ngPAY Orbit",
    statusBarStyle: "black-translucent",
  },
  openGraph: {
    title: "ngPAY Orbit — Money That Routes Itself",
    description:
      "One link. Every destination. Africa-to-global programmable money, built on Stellar.",
    images: [
      { url: "/brand/og.png", width: 1200, height: 630, type: "image/png", alt: "ngPAY Orbit" },
      { url: "/brand/og.svg", width: 1200, height: 630, type: "image/svg+xml", alt: "ngPAY Orbit" },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "ngPAY Orbit — Money That Routes Itself",
    description:
      "One link. Every destination. Africa-to-global programmable money, built on Stellar.",
    images: ["/brand/og.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#050908",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${jakarta.variable} ${jetbrains.variable}`}>
      <body className="min-h-screen bg-[#050908] text-[#F3F7F5] antialiased selection:bg-[#10B981]/30">
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="beforeInteractive"
        />
        <TelegramProvider>
          <PwaProvider>
            <CurrencyProvider>
              <WalletProvider>
                <OrbitShell>{children}</OrbitShell>
              </WalletProvider>
            </CurrencyProvider>
          </PwaProvider>
        </TelegramProvider>
      </body>
    </html>
  );
}
