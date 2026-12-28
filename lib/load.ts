import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Material } from "./proposal";

export async function loadMaterials(supabase: SupabaseClient, proposalId: string): Promise<Material[]> {
  const { data, error } = await supabase.from("source_materials").select("id, name, body").eq("proposal_id", proposalId).order("created_at");
  if (error) throw new Error(`Loading material failed: ${error.code} ${error.message}`);
  return data;
}
