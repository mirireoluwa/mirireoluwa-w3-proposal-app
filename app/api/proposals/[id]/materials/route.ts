import { after } from "next/server";
import { report, sendAlerts } from "@/lib/alerts";
import { answer, problem, refuse } from "@/lib/api";
import { checkText, MaterialError, readFile } from "@/lib/extract";
import { cleanText } from "@/lib/proposal";
import { createClient } from "@/lib/supabase";
import { log } from "@/lib/log";

export const maxDuration = 60;

/** Adds one piece of supporting material: an uploaded file or pasted text. The file itself isn't kept. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const refused = await refuse(request, id);
  if (refused) return refused;
  try {
    const form = await request.formData().catch(() => { throw new MaterialError("That upload didn't arrive in one piece. Try again."); });
    const file = form.get("file");
    const isFile = file instanceof File && file.name !== "";
    const text = checkText(isFile ? await readFile(file) : String(form.get("text") ?? ""));
    const name = cleanText(isFile ? file.name : String(form.get("name") ?? "")).replace(/\s+/g, " ").slice(0, 160) || "Pasted notes";

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("add_material", { p_proposal_id: id, p_name: name, p_body: text });
    if (error) throw error;
    log.info(data.ok ? "material.added" : "material.refused", { proposal: id, characters: text.length, code: data.code });
    return data.ok ? Response.json({ ok: true }) : answer(409, problem(data.code));
  } catch (error) {
    if (error instanceof MaterialError) {
      log.warn("material.unreadable", { proposal: id, problem: error.message });
      return answer(422, error.message);
    }
    log.error("material.broke", error, { proposal: id });
    after(async () => {
      const supabase = await createClient();
      await report(supabase, "material", "Supporting material couldn't be added.", error, id);
      await sendAlerts(supabase);
    });
    return answer(500, "The material couldn't be added. Try again.");
  }
}
