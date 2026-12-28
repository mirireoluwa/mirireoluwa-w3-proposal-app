import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseKey, supabaseUrl } from "./env";
import type { Sections } from "./proposal";

/** Everything a client sees, on the page and in the PDF. */
export type ClientProposal = { client_name: string; company_name: string; salesperson_name: string; date_of_call: string; sections: Sections };

/** Null for every link that isn't open: wrong, closed, run out, or no longer approved. The answer never says which. */
export async function openShare(token: string): Promise<ClientProposal | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  // Asks as a visitor, never as the signed-in person, so a colleague previewing the link sees what the client sees.
  const visitor = createClient(supabaseUrl(), supabaseKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await visitor.rpc("open_share", { p_token: token });
  if (error) throw new Error(`Opening a client link failed: ${error.code} ${error.message}`);
  return data;
}

export const longDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
