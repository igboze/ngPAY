/**
 * Custom Worker entry for ngPAY Orbit on Cloudflare.
 *
 * Why this exists (instead of entrypoint: "vinext/server/fetch-handler"):
 * a Durable Object class must be exported from the Worker's entry
 * module. vinext documents exactly this delegation pattern in
 * `vinext/server/fetch-handler` ("import and delegate to it from a
 * custom worker"), and its Cloudflare init treats `./worker/index.ts`
 * as the custom-entry convention. All page/API traffic still goes to
 * the vinext handler unchanged — Web + Telegram parity is untouched.
 *
 * Before delegating, stash the request's bindings where server code can
 * reach them (`globalThis.__env`): Next/vinext route handlers do not
 * receive the Worker `env`, and bindings are not globals in workerd.
 * That includes the AgentStoreDO namespace via `ctx.exports` — the
 * cf/config way to reach this Worker's own Durable Object export
 * (declared in cloudflare.config.ts `exports`) without a self-binding.
 * src/lib/agent-store.ts resolves DO > KV > memory from there.
 */
import handler from "vinext/server/fetch-handler";
import { applySecurityHeaders } from "../src/lib/security-headers";

export { AgentStoreDO } from "./agent-store-do";

interface WorkerEnv {
  [key: string]: unknown;
}

interface WorkerExecutionContext {
  exports?: Record<string, unknown>;
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

type FetchHandler = {
  fetch(
    request: Request,
    env: WorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<Response>;
};

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<Response> {
    const g = globalThis as Record<string, unknown>;
    const prev = (g.__env as Record<string, unknown> | undefined) ?? {};
    g.__env = {
      ...prev,
      ...env,
      // Always this request's namespace object: ctx.exports factories
      // are I/O objects bound to their request and must not be reused
      // from an earlier request in the same isolate.
      AGENT_STORE_DO: ctx.exports?.AgentStoreDO ?? env.AGENT_STORE_DO,
    };
    const response = await (handler as FetchHandler).fetch(request, env, ctx);
    // Security headers on every worker-served response (pages + API).
    // 101 Switching Protocols has no mutable header copy path — pass through.
    if (response.status === 101) return response;
    const headers = new Headers(response.headers);
    applySecurityHeaders(headers, new URL(request.url).protocol === "https:");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
