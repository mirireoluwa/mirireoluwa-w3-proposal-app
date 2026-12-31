"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { report, sendAlerts } from "@/lib/alerts";
import { FIELDS, isRealDate, type Intake } from "@/lib/intake";
import { createClient } from "@/lib/supabase";
import { log } from "@/lib/log";

const Input = z.object({
  clientKey: z.uuid(),
  id: z.uuid().nullable(),
  version: z.number().int().positive().nullable(),
  fields: z.object(Object.fromEntries(FIELDS.map((f) => [f.key, z.string().max(f.max)]))),
});

/** Another proposal for the same client: the person's own, or a colleague's, which they can't open. */
export type Twin = { id: string; company_name: string } | { colleague: string };
export type SaveResult =
  | { ok: true; id: string; version: number; twin: Twin | null }
  | { ok: false; code: "stale" | "locked" | "signed_out" | "not_allowed" | "failed" };

export async function saveIntake(input: { clientKey: string; id: string | null; version: number | null; fields: Intake }): Promise<SaveResult> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, code: "failed" };
  const { clientKey, id, version } = parsed.data;
  const fields = parsed.data.fields as Intake;
  // An impossible date is shown as an error on the form. Everything else still gets saved.
  if (!isRealDate(fields.date_of_call)) fields.date_of_call = "";

  try {
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getClaims();
    if (!auth) return { ok: false, code: "signed_out" };

    const { data, error } = await supabase.rpc("save_intake", {
      p_client_key: clientKey, p_fields: fields, p_proposal_id: id, p_expected_version: version,
    });
    if (error) throw error;
    if (!data.ok) {
      log.warn("notes.not_saved", { proposal: id, code: data.code });
      const known = ["stale", "locked", "not_allowed"] as const;
      return { ok: false, code: known.find((c) => c === data.code) ?? "failed" };
    }

    log.info("notes.saved", { proposal: data.id, save: data.lock_version, user: auth.claims.sub });

    // Same client and call already written up? Warn, but let the person decide.
    let twin: Twin | null = null;
    if (fields.client_email.trim() && fields.date_of_call) {
      const { data: twins } = await supabase.from("proposals").select("id, company_name")
        .eq("owner_id", auth.claims.sub).eq("client_email", fields.client_email.trim().toLowerCase())
        .eq("date_of_call", fields.date_of_call).neq("id", data.id).limit(1);
      twin = twins?.[0] ?? null;
    }
    if (!twin) {
      const { data: colleague } = await supabase.rpc("client_with_colleague", { p_proposal_id: data.id });
      twin = colleague ? { colleague } : null;
    }
    // Drop the browser's remembered copies, so Back never shows the text from before this save.
    revalidatePath("/proposals", "layout");
    return { ok: true, id: data.id, version: data.lock_version, twin };
  } catch (error) {
    log.error("notes.broke", error, { proposal: id });
    after(async () => {
      const supabase = await createClient();
      await report(supabase, "intake", "The notes for a proposal couldn't be saved.", error, id);
      await sendAlerts(supabase);
    });
    return { ok: false, code: "failed" };
  }
}
