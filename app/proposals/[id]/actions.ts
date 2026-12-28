"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { problem } from "@/lib/api";
import { loadProposal } from "@/lib/load";
import { cleanText, isSection, MAX_SECTION } from "@/lib/proposal";
import { createClient } from "@/lib/supabase";

type Result = { ok: true } | { ok: false; message: string };
type Loaded = NonNullable<Awaited<ReturnType<typeof loadProposal>>>;
type Extra = { messages?: Record<string, string>; check?: (proposal: Loaded) => string | Record<string, unknown> };
const Id = z.uuid();

/** `messages` replaces the usual wording for some answers. `check` runs first and can refuse, or add what it checked. */
async function run(name: string, args: Record<string, unknown>, { messages = {}, check }: Extra = {}): Promise<Result> {
  try {
    if (!Id.safeParse(args.p_proposal_id).success) return { ok: false, message: problem("not_found") };
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return { ok: false, message: "You've been signed out. Sign in again in a new tab, then try again." };
    let checked = {};
    if (check) {
      const proposal = await loadProposal(supabase, String(args.p_proposal_id));
      if (!proposal) return { ok: false, message: problem("not_found") };
      const answer = check(proposal);
      if (typeof answer === "string") return { ok: false, message: answer };
      checked = answer;
    }
    const { data, error } = await supabase.rpc(name, { ...args, ...checked });
    if (error) throw error;
    if (!data.ok) return { ok: false, message: messages[data.code] ?? problem(data.code) };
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

const fixFirst = (count: number) => `${count} ${count === 1 ? "thing needs" : "things need"} fixing first. Reload to see ${count === 1 ? "it" : "them"}.`;

/** Checks the text against the notes once more, then names exactly what was checked, so nothing can change in between. */
export async function submitForReview(id: string): Promise<Result> {
  return run("submit_for_review", { p_proposal_id: id }, {
    messages: { stale: "The proposal changed while it was being checked. Reload, then submit it again." },
    check: ({ row, version, review, materials }) => !version || !review ? problem("no_draft")
      : review.mustFix.length > 0 ? fixFirst(review.mustFix.length)
      : { p_version: version.number, p_lock_version: row.lock_version, p_materials: materials.map((m) => m.id) },
  });
}
export async function takeBack(id: string, from: "in_review" | "approved"): Promise<Result> {
  return run("take_back", { p_proposal_id: id, p_from: from }, { messages: { not_in_review: "A colleague has just decided on this proposal. Reload to see what they said." } });
}

const DECISION = { stale: "This proposal changed since you opened it. Reload and read the new version before you decide." };
export async function approve(id: string, fingerprint: string): Promise<Result> {
  return run("decide_review", { p_proposal_id: id, p_fingerprint: fingerprint, p_decision: "approved" }, {
    messages: DECISION, check: ({ review }) => !review ? problem("no_draft") : review.mustFix.length > 0 ? fixFirst(review.mustFix.length) : {},
  });
}
const Request = z.object({ comment: z.string().max(2000), notes: z.record(z.string(), z.string().max(1000)) });
export async function askForChanges(id: string, fingerprint: string, request: z.infer<typeof Request>): Promise<Result> {
  const parsed = Request.safeParse(request);
  if (!parsed.success) return { ok: false, message: "A comment can have up to 2,000 characters, and a note on a section up to 1,000." };
  const notes = Object.fromEntries(Object.entries(parsed.data.notes).filter(([key]) => isSection(key)).map(([key, text]) => [key, cleanText(text)]));
  return run("decide_review", { p_proposal_id: id, p_fingerprint: fingerprint, p_decision: "changes_requested", p_comment: cleanText(parsed.data.comment), p_notes: notes }, { messages: DECISION });
}
