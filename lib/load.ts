import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toIntake } from "./intake";
import { reviewProposal, type Fact, type Inputs, type Material, type Sections } from "./proposal";

export async function loadMaterials(supabase: SupabaseClient, proposalId: string): Promise<Material[]> {
  const { data, error } = await supabase.from("source_materials").select("id, name, body").eq("proposal_id", proposalId).order("created_at");
  if (error) throw new Error(`Loading material failed: ${error.code} ${error.message}`);
  return data;
}

/** A proposal with its newest text, checked against the notes. The page and every review step use this one path. Null when it isn't visible. */
export async function loadProposal(supabase: SupabaseClient, id: string) {
  const [proposal, materials] = await Promise.all([supabase.from("proposals").select("*").eq("id", id).maybeSingle(), loadMaterials(supabase, id)]);
  if (proposal.error) throw new Error(`Opening proposal text failed: ${proposal.error.code} ${proposal.error.message}`);
  const row = proposal.data;
  if (!row) return null;
  // Read by number after the proposal row, so the text always belongs to the version we say it is.
  const { data: version, error } = await supabase.from("proposal_versions").select("number, sections, facts, questions, inputs, ai_calls(model, cost_usd, duration_ms)")
    .eq("proposal_id", id).eq("number", row.current_version ?? 0).maybeSingle();
  if (error) throw new Error(`Opening proposal version failed: ${error.code} ${error.message}`);
  const intake = toIntake(row);
  const review = version && reviewProposal({ sections: version.sections as Sections, facts: (version.facts ?? []) as Fact[], intake, materials, basedOn: version.inputs as Inputs });
  return { row, intake, materials, version, review };
}
