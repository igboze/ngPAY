import { bindings, defineConfig, defineWorker, exports } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "ngpay-orbit",
    // Custom entry (worker/index.ts) delegates fetch to
    // vinext/server/fetch-handler and exports the AgentStoreDO Durable
    // Object class — a DO class must be exported from the entry module.
    entrypoint: "./worker/index.ts",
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
    // Durable Object: strict-atomic replay + daily-spend arbitration
    // for agent payments (docs/threat-model.md §5). First deploy with
    // this entry creates the namespace (the cf tooling generates the
    // migration); renaming the class later needs a "renamed" entry.
    // Handlers reach it via ctx.exports.AgentStoreDO (stashed by
    // worker/index.ts), so no env self-binding is declared here.
    exports: {
      AgentStoreDO: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      // KV fallback for the agent store + pilot signups / Paj dedupe.
      // Create once: npx wrangler kv namespace create AGENT_STORE
      // then set the returned id here / in wrangler config (docs/x402-mcp.md).
      AGENT_STORE: bindings.kv(),
    },
  }),
});
