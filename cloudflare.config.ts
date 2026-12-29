import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "ngpay-orbit",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-29",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      // Durable replay + daily-spend store for agent payments.
      // Create once: npx wrangler kv namespace create AGENT_STORE
      // then set the returned id here / in wrangler config (docs/x402-mcp.md).
      AGENT_STORE: bindings.kv(),
    },
  }),
});
