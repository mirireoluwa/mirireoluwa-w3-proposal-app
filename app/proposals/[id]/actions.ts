"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { problem } from "@/lib/api";
import { cleanText, isSection, MAX_SECTION } from "@/lib/proposal";
import { createClient } from "@/lib/supabase";

type Result = { ok: true } | { ok: false; message: string };
const Id = z.uuid();

async function run(name: string, args: Record<string, unknown>): Promise<Result> {
  try {
    if (!Id.safeParse(args.p_proposal_id).success) return { ok: false, message: problem("not_found") };
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return { ok: false, message: "You've been signed out. Sign in again in a new tab, then try again." };
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    if (!data.ok) return { ok: false, message: problem(data.code) };
    revalidatePath("/proposals", "layout");
    return { ok: true };
  } catch (error) {
    console.error(`${name} failed`, error);
    return { ok: false, message: "That wasn't saved. Try again." };
  }
}

export async function saveSection(id: string, section: string, before: string, after: string): Promise<Result> {
  if (!isSection(section) || typeof before !== "string" || typeof after !== "string") return { ok: false, message: problem("") };
  if (after.length > MAX_SECTION) return { ok: false, message: `A section can have up to ${MAX_SECTION.toLocaleString("en-GB")} characters.` };
  return run("save_section", { p_proposal_id: id, p_section: section, p_old: before, p_new: cleanText(after) });
}
export async function restoreVersion(id: string, number: number, current: number): Promise<Result> {
  return run("restore_version", { p_proposal_id: id, p_number: number, p_current: current });
}
export async function removeMaterial(id: string, material: string): Promise<Result> {
  return run("remove_material", { p_proposal_id: id, p_material_id: material });
}
