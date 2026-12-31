/**
 * ngPAY Orbit — security response headers (Low: none were set).
 *
 * Applied in two places so every deployment shape is covered:
 *   - worker/index.ts wraps the vinext handler response (Cloudflare:
 *     pages, API routes, and worker-first assets).
 *   - next.config.ts `headers()` for a plain Next deployment.
 *
 * CSP notes (must not break the product):
 *   - Telegram Mini App: script-src allows telegram.org (the WebApp
 *     SDK in layout.tsx) and frame-ancestors allows Telegram web
 *     clients to embed us. X-Frame-Options: SAMEORIGIN is also sent
 *     for older browsers; modern browsers let CSP frame-ancestors
 *     take precedence, so Telegram embedding still works there.
 *   - Next.js hydration needs inline scripts/styles; there is no
 *     nonce pipeline in the vinext build, so 'unsafe-inline' stays
 *     for script/style. 'wasm-unsafe-eval' covers Stellar/PQ WASM.
 *   - Fonts are self-hosted by next/font; Google Fonts origins are
 *     allowed as a fallback so a font change cannot blank the UI.
 *   - img-src allows https: because Paj bank logos are remote; QR
 *     codes are data: URLs. connect-src lists the Stellar testnet
 *     endpoints the browser wallet kit talks to directly.
 *   - No upgrade-insecure-requests / HSTS preload: HSTS is sent only
 *     on https responses (worker) and preload would be wrong for a
 *     workers.dev subdomain we do not control the parent of.
 */

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://telegram.org",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://telegram.org https://soroban-testnet.stellar.org https://horizon-testnet.stellar.org https://friendbot.stellar.org https://albedo.link",
  "frame-src 'self' https://albedo.link https://telegram.org https://web.telegram.org",
  "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Frame-Options": "SAMEORIGIN",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), clipboard-write=(self)",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

/** Set headers on a Headers object; HSTS only when the request is https. */
export function applySecurityHeaders(headers: Headers, isHttps: boolean): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (name === "Strict-Transport-Security" && !isHttps) continue;
    headers.set(name, value);
  }
}
