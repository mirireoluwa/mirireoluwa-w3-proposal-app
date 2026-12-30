import "server-only";
import { z } from "zod";
import { getMember } from "./session";

/** Checks shared by the two upload and writing addresses. Returns a refusal, or null when all is well. */
export async function refuse(request: Request, id: string): Promise<Response | null> {
  // Another website must not be able to trigger paid work with a signed-in person's cookies.
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) return answer(403, "This request didn't come from the app.");
  if (!z.uuid().safeParse(id).success) return answer(404, "That proposal doesn't exist.");
  if (!(await getMember())) return answer(401, "You've been signed out. Sign in again in a new tab, then try again.");
  return null;
}
export const answer = (status: number, message: string) => Response.json({ ok: false, message }, { status });

/** Plain English for the codes the database functions answer with. */
export const PROBLEMS: Record<string, string> = {
  not_allowed: "Your account can't do this.",
  not_found: "That proposal doesn't exist, or it belongs to someone else.",
  locked: "This proposal has moved past drafting, so it can't be changed here.",
  no_draft: "There's no draft to change yet.",
  stale: "This text changed in another tab or window. Reload to see the latest version, then try again.",
  busy: "Claude is already writing this proposal. Wait for it to finish.",
  limit_person: "You've used today's 30 Claude requests. The limit resets at midnight.",
  limit_team: "The team has used today's Claude requests. The limit resets at midnight.",
  not_ready: "Some things still need fixing before a colleague can review this. Reload to see them.",
  own_proposal: "You wrote this proposal, so a colleague has to approve it.",
  not_in_review: "This proposal isn't waiting for review any more. Reload to see where it stands.",
  not_approved: "This proposal isn't approved any more. Reload to see where it stands.",
  sending: "This proposal is already being sent.",
  already_sent: "The client already has this proposal.",
  unconfirmed: "Nobody knows yet whether the last email arrived. Answer that first.",
  not_sent: "Only a proposal that was sent can have an answer. Reload to see where it stands.",
  bad_colleague: "That colleague can't take proposals. Choose someone else.",
  own_approval: "This colleague approved the proposal, so they can't also be the one who sends it. Choose someone else.",
  admin_deletes: "A client may have seen this proposal, so only an admin can delete it.",
  not_unconfirmed: "That has already been answered. Reload to see where it stands.",
  limit_mail: "The team has sent 50 emails in a day, which is the limit. Try again tomorrow, or copy the client link.",
  bad_pdf: "The PDF couldn't be made, so nothing went to the client. Try again.",
  needs_comment: "Say what should change, either overall or beside a section.",
  duplicate: "That material is already here.",
  too_many: "A proposal can have up to 5 pieces of material. Remove one first.",
};
export const problem = (code: string) => PROBLEMS[code] ?? "Something went wrong. Try again.";
