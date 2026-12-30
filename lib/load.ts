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
  const versions = () => supabase.from("proposal_versions").select("number, sections, facts, questions, inputs, ai_calls(model, cost_usd, duration_ms)").eq("proposal_id", id);
  const [proposal, newest, materials, clients] = await Promise.all([
    supabase.from("proposals").select("*").eq("id", id).maybeSingle(),
    versions().order("number", { ascending: false }).limit(1).maybeSingle(),
    loadMaterials(supabase, id),
    // Only the clients this person may see. The approver sees more of them than the salesperson, so the check runs again there.
    supabase.from("proposals").select("company_name").neq("id", id).neq("company_name", "").order("updated_at", { ascending: false }).limit(1000),
  ]);
  const failed = proposal.error ?? newest.error ?? clients.error;
  if (failed) throw new Error(`Opening proposal text failed: ${failed.code} ${failed.message}`);
  const row = proposal.data;
  if (!row) return null;
  // Asked for together with the row to save a trip. If someone saved in between, the numbers differ and the right one is read again.
  let version = newest.data;
  if (version?.number !== (row.current_version ?? undefined)) {
    const again = await versions().eq("number", row.current_version ?? 0).maybeSingle();
    if (again.error) throw new Error(`Opening proposal version failed: ${again.error.code} ${again.error.message}`);
    version = again.data;
  }
  const intake = toIntake(row);
  const review = version && reviewProposal({ sections: version.sections as Sections, facts: (version.facts ?? []) as Fact[], intake, materials, basedOn: version.inputs as Inputs, clients: (clients.data ?? []).map((c) => c.company_name) });
  return { row, intake, materials, version, review };
}
