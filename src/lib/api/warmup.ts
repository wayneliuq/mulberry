import { supabase } from "../supabase/client";

/**
 * Supabase edge functions boot a fresh worker after a few idle minutes, and
 * that first request pays roughly an extra second. Sending a cheap request
 * ahead of a likely save (admin session restored, game page opened, round
 * form opened, tab brought back) moves that boot off the save itself.
 *
 * The ping is a GET, which `admin-write` answers with 405 before reading any
 * input or touching the database. At most one ping per interval.
 */
export const ADMIN_WRITE_WARM_INTERVAL_MS = 60_000;

let lastWarmAt = Number.NEGATIVE_INFINITY;

export function warmAdminWrite(now: number = Date.now()): boolean {
  if (import.meta.env?.MODE === "test") {
    return false;
  }
  if (now - lastWarmAt < ADMIN_WRITE_WARM_INTERVAL_MS) {
    return false;
  }
  lastWarmAt = now;
  void supabase.functions
    .invoke("admin-write", { method: "GET" })
    .catch(() => undefined);
  return true;
}
