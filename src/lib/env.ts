/// <reference types="vite/client" />
import { z } from "zod";

const envSchema = z.object({
  VITE_SUPABASE_URL: z.string().url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(1),
});

export type ClientEnv = z.infer<typeof envSchema>;

export function parseClientEnv(
  source: Record<string, string | undefined>,
): ClientEnv {
  return envSchema.parse(source);
}

let cachedClientEnv: ClientEnv | null = null;

/**
 * Vite injects `import.meta.env` into the browser build and tests. Node tools
 * that import the API layer straight from source with `tsx` (the agent CLI in
 * `scripts/agent`) have no `import.meta.env`, so they fall back to
 * `process.env`.
 */
function readEnvSource(): Record<string, string | undefined> {
  // Keep `import.meta.env` written out literally: Vite and Vitest replace it
  // textually, so a cast around `import.meta` would hide it from them.
  const viteEnv: Record<string, string | undefined> | undefined =
    import.meta.env;
  if (viteEnv) {
    return viteEnv;
  }
  const nodeProcess = (
    globalThis as { process?: { env: Record<string, string | undefined> } }
  ).process;
  return nodeProcess?.env ?? {};
}

export function getClientEnv(): ClientEnv {
  if (!cachedClientEnv) {
    cachedClientEnv = parseClientEnv(readEnvSource());
  }

  return cachedClientEnv;
}
