import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

const STUCK = 2 * 60 * 1000;

/** A send that nobody finished becomes "not confirmed", the next time anyone looks at it. True when that happened. */
export async function settleIfStuck(supabase: SupabaseClient, since: string) {
  if (Date.now() - new Date(since).getTime() < STUCK) return false;
  const { data, error } = await supabase.rpc("settle_deliveries");
  if (error) throw new Error(`Settling an unfinished email failed: ${error.code} ${error.message}`);
  return data > 0;
}
