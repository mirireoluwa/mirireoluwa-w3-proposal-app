"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { report, sendAlerts } from "@/lib/alerts";
import { problem } from "@/lib/api";
import { clientEmail, mayEmail } from "@/lib/email";
import { appUrl, mailAllowed, mailSettings, SetupError } from "@/lib/env";
import { loadProposal } from "@/lib/load";
import { sendMail, type Outcome } from "@/lib/mail";
import { pdfProblem, renderPdf } from "@/lib/pdf/render";
import { cleanText, isSection, MAX_SECTION, type Sections } from "@/lib/proposal";
import type { ClientProposal } from "@/lib/share";
import { createClient } from "@/lib/supabase";
import { log } from "@/lib/log";

type Result = { ok: true } | { ok: false; message: string };
type Loaded = NonNullable<Awaited<ReturnType<typeof loadProposal>>>;
type Extra = { messages?: Record<string, string>; check?: (proposal: Loaded) => string | Record<string, unknown> | Promise<string | Record<string, unknown>> };
const Id = z.uuid();

const STEP = { save_section: "editing", restore_version: "editing", remove_material: "material", create_share: "client_link", close_share: "client_link", resolve_delivery: "delivery" } as const;
/** Puts a problem in Activity and emails the admin, once the person has their answer. */
const tell = (step: Parameters<typeof report>[1], message: string, error: unknown, id: string) => after(async () => {
  const supabase = await createClient();
  await report(supabase, step, message, error, id);
  await sendAlerts(supabase);
});

/** `messages` replaces the usual wording for some answers. `check` runs first and can refuse, or add what it checked. */
async function run(name: string, args: Record<string, unknown>, { messages = {}, check }: Extra = {}): Promise<Result> {
  const who: Record<string, string | undefined> = { proposal: String(args.p_proposal_id), decision: args.p_decision as string | undefined };
  try {
    if (!Id.safeParse(args.p_proposal_id).success) return { ok: false, message: problem("not_found") };
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getClaims();
    if (!auth) return { ok: false, message: "You've been signed out. Sign in again in a new tab, then try again." };
    who.user = auth.claims.sub;
    let checked = {};
    if (check) {
      const proposal = await loadProposal(supabase, String(args.p_proposal_id));
      if (!proposal) return { ok: false, message: problem("not_found") };
      const answer = await check(proposal);
      if (typeof answer === "string") {
        log.warn(`${name}.refused`, { ...who, problem: answer });
        return { ok: false, message: answer };
      }
      checked = answer;
    }
    const { data, error } = await supabase.rpc(name, { ...args, ...checked });
    if (error) throw error;
    if (!data.ok) {
      log.warn(`${name}.refused`, { ...who, code: data.code });
      return { ok: false, message: messages[data.code] ?? problem(data.code) };
    }
    log.info(`${name}.ok`, who);
    revalidatePath("/proposals", "layout");
    return { ok: true };
  } catch (error) {
    log.error(`${name}.broke`, error, who);
    tell(STEP[name as keyof typeof STEP] ?? "review", "A change to a proposal couldn't be saved.", error, String(args.p_proposal_id));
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

const clientView = (row: Loaded["row"], sections: unknown): ClientProposal =>
  ({ client_name: row.client_name, company_name: row.company_name, salesperson_name: row.salesperson_name, date_of_call: row.date_of_call, sections: sections as Sections });

const fixFirst = (count: number) => `${count} ${count === 1 ? "thing needs" : "things need"} fixing first. Reload to see ${count === 1 ? "it" : "them"}.`;

/** Checks the text against the notes once more, then names exactly what was checked, so nothing can change in between. */
export async function submitForReview(id: string): Promise<Result> {
  return run("submit_for_review", { p_proposal_id: id }, {
    messages: { stale: "The proposal changed while it was being checked. Reload, then submit it again." },
    check: ({ row, version, review, materials }) => !version || !review ? problem("no_draft")
      : review.mustFix.length > 0 ? fixFirst(review.mustFix.length)
      : pdfProblem(clientView(row, version.sections)) ?? { p_version: version.number, p_lock_version: row.lock_version, p_materials: materials.map((m) => m.id) },
  });
}
export async function takeBack(id: string, from: "in_review" | "approved" | "send_failed" | "sent"): Promise<Result> {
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

export async function recordOutcome(id: string, outcome: "accepted" | "declined" | null, note = ""): Promise<Result> {
  if (![null, "accepted", "declined"].includes(outcome) || typeof note !== "string") return { ok: false, message: problem("") };
  return run("record_outcome", { p_proposal_id: id, p_outcome: outcome, p_note: cleanText(note).slice(0, 500) });
}
export async function handOver(id: string, to: string): Promise<Result> {
  if (!Id.safeParse(to).success) return { ok: false, message: problem("bad_colleague") };
  return run("hand_over", { p_proposal_id: id, p_to: to }, { messages: { busy: "Claude is still writing. Wait for it to finish, then hand it over." } });
}
export async function deleteProposal(id: string): Promise<Result> {
  return run("delete_proposal", { p_proposal_id: id }, {
    messages: { busy: "Claude is still writing. Wait for it to finish, then delete it.", locked: "Take it back from review first, then delete it." },
  });
}

/** The PDF is made once here, so a client never gets a link to a proposal whose PDF doesn't work. */
async function clientReady({ row, version }: Loaded): Promise<string | Record<string, unknown>> {
  if (!version || !row.approved_fingerprint) return problem("not_approved");
  const view = clientView(row, version.sections);
  try {
    const wrong = pdfProblem(view);
    if (wrong) return wrong;
    await renderPdf(view);
  } catch (error) {
    log.error("pdf.broke", error, { proposal: row.id });
    tell("client_link", "The PDF of an approved proposal couldn't be made.", error, row.id);
    return problem("bad_pdf");
  }
  return {};
}
export async function makeClientLink(id: string): Promise<Result> {
  return run("create_share", { p_proposal_id: id }, { check: clientReady });
}
export async function closeClientLink(id: string): Promise<Result> {
  return run("close_share", { p_proposal_id: id });
}

/** Everything that can be checked is checked before the send is claimed. After that there is one try, and its outcome is written down. */
export async function sendToClient(id: string, fingerprint: string): Promise<Result> {
  let claimed = false;
  try {
    if (!Id.safeParse(id).success || typeof fingerprint !== "string") return { ok: false, message: problem("not_found") };
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getClaims();
    if (!auth) return { ok: false, message: "You've been signed out. Sign in again in a new tab, then try again." };
    const proposal = await loadProposal(supabase, id);
    if (!proposal) return { ok: false, message: problem("not_found") };
    mailSettings();                               // a missing setting stops here, by name
    if (!mayEmail(proposal.row.client_email, mailAllowed())) {
      log.warn("email.refused", { proposal: id, code: "not_on_list" });
      return { ok: false, message: "This test version only emails addresses on its list, and this one isn't there. Copy the client link instead." };
    }
    const ready = await clientReady(proposal);
    if (typeof ready === "string") {
      log.warn("email.refused", { proposal: id, problem: ready });
      return { ok: false, message: ready };
    }

    const { data: claim, error } = await supabase.rpc("start_delivery", { p_proposal_id: id, p_fingerprint: fingerprint });
    if (error) throw error;
    if (!claim.ok) log.warn("email.refused", { proposal: id, code: claim.code });
    if (!claim.ok) return { ok: false, message: claim.code === "stale" ? "This proposal changed since you opened it. Reload and look again before you send it." : problem(claim.code) };
    claimed = true;
    const result: Outcome = await sendMail({ id: claim.delivery_id, to: claim.client_email, ...clientEmail(claim, `${appUrl()}/p/${claim.token}`) });

    if (result.outcome === "sent") log.info("email.sent", { proposal: id, delivery: claim.delivery_id });
    else log.warn(`email.${result.outcome}`, { proposal: id, delivery: claim.delivery_id, problem: result.detail ?? result.reason });

    // If this can't be written down, the proposal becomes "not confirmed" after two minutes. It is never sent again by itself.
    const answer = { p_delivery_id: claim.delivery_id, p_outcome: result.outcome, p_reason: result.reason, p_detail: result.detail ?? null };
    const saved = await supabase.rpc("finish_delivery", answer);
    if (saved.error && (await supabase.rpc("finish_delivery", answer)).error) throw saved.error;
    if (result.outcome !== "sent") after(() => sendAlerts(supabase));
    revalidatePath("/proposals", "layout");
    return { ok: true };                          // sent or not, the page now says which
  } catch (error) {
    log.error("email.broke", error, { proposal: id, may_have_left: claimed });
    tell("delivery", claimed ? "An email may have gone out, but the app couldn't record it." : error instanceof SetupError ? `Email isn't set up. ${error.message}` : "An email to a client couldn't be started.", error, id);
    if (claimed) {
      revalidatePath("/proposals", "layout");
      return { ok: false, message: "The email may have gone out, but the app couldn't record it. Don't send it again yet. This page will ask you about it in two minutes." };
    }
    return { ok: false, message: error instanceof SetupError ? `Email isn't set up yet. ${error.message}` : "Nothing was sent. Try again." };
  }
}
export async function resolveDelivery(id: string, arrived: boolean): Promise<Result> {
  return run("resolve_delivery", { p_proposal_id: id, p_arrived: arrived === true });
}
