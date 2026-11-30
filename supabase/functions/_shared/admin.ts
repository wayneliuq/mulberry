import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@4";
import { corsHeaders } from "./cors.ts";

const adminPayloadSchema = z.object({
  password: z.string().trim().min(1),
});

export type AdminClient = SupabaseClient;

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

export function methodNotAllowedResponse() {
  return jsonResponse({ error: "Method not allowed" }, 405);
}

export function invalidRequestResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Invalid request";
  return jsonResponse({ error: message }, 400);
}

export function serverErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Server error";
  return jsonResponse({ error: message }, 500);
}

export function assertEnv(name: string) {
  const value = Deno.env.get(name);

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

export async function createAdminClient() {
  const supabaseUrl = assertEnv("SUPABASE_URL");
  const serviceRoleKey = assertEnv("SUPABASE_SERVICE_ROLE_KEY");

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
    },
  });
}

export async function verifyAdminPassword(
  supabase: AdminClient,
  password: string,
) {
  const { data, error } = await supabase.rpc("verify_admin_password", {
    candidate: password,
  });

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    const invalidError = new Error("Invalid admin password");
    invalidError.name = "UnauthorizedError";
    throw invalidError;
  }
}

export async function createVerifiedAdminClient(
  payload: unknown,
): Promise<{ payload: z.infer<typeof adminPayloadSchema>; supabase: AdminClient }> {
  const parsedPayload = adminPayloadSchema.parse(payload);
  const supabase = await createAdminClient();

  await verifyAdminPassword(supabase, parsedPayload.password);

  return {
    payload: parsedPayload,
    supabase,
  };
}

/**
 * Validates the payload and starts the password check without waiting for it,
 * so a handler can run its read-only lookups while the check is in flight.
 * Every caller must settle `verification` (see `afterVerification`) before it
 * writes anything or returns a result.
 */
export async function startVerifiedAdminClient(
  payload: unknown,
): Promise<{ supabase: AdminClient; verification: Promise<void> }> {
  const parsedPayload = adminPayloadSchema.parse(payload);
  const supabase = await createAdminClient();
  const verification = verifyAdminPassword(supabase, parsedPayload.password);
  // Rejections are surfaced by afterVerification; this only stops the runtime
  // from reporting an unhandled rejection in the meantime.
  verification.catch(() => undefined);
  return { supabase, verification };
}

export type Settled<T> =
  | { ok: true; value: T }
  | { ok: false; error: unknown };

/** Runs a lookup now; `unwrap` rethrows its error at the point it is used. */
export function settle<T>(promise: PromiseLike<T>): Promise<Settled<T>> {
  return Promise.resolve(promise).then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
}

export function unwrap<T>(result: Settled<T>): T {
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

/**
 * Waits for the password check and the given lookups together. A failed
 * password check always wins, so a bad password gets the same 401 as before
 * whatever the lookups did.
 */
export async function afterVerification<T>(
  verification: Promise<void>,
  lookups: Promise<T>,
): Promise<T> {
  const [verified, result] = await Promise.all([
    settle(verification),
    lookups,
  ]);
  unwrap(verified);
  return result;
}

export async function insertAuditLog(
  supabase: AdminClient,
  eventType: string,
  entityType: string,
  entityId: string,
  payload: Record<string, unknown>,
) {
  const { error } = await supabase.from("audit_log").insert({
    event_type: eventType,
    entity_type: entityType,
    entity_id: entityId,
    payload,
  });

  if (error) {
    throw new Error(error.message);
  }
}
