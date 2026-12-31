/**
 * Minimal type shim for the `cloudflare:workers` runtime module.
 *
 * The repo does not depend on `@cloudflare/workers-types` directly, and
 * pulling its full global type surface into the Next.js typecheck would
 * collide with the DOM lib. This declares only what `worker/` uses; the
 * real implementations are provided by the Workers runtime at deploy.
 * If `@cloudflare/workers-types` is ever added as a devDependency,
 * delete this file and reference those types for `worker/` instead.
 */
declare module "cloudflare:workers" {
  export interface DurableObjectStorage {
    get<T = unknown>(key: string): Promise<T | undefined>;
    put(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    list<T = unknown>(options?: {
      prefix?: string;
    }): Promise<Map<string, T>>;
  }

  export interface DurableObjectState {
    storage: DurableObjectStorage;
    blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
  }

  export abstract class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState;
    protected env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }
}
