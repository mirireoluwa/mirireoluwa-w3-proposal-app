import { after } from "next/server";
import { z } from "zod";
import { sendAlerts } from "@/lib/alerts";
import { answer } from "@/lib/api";
import { getMember } from "@/lib/session";
import { createClient } from "@/lib/supabase";
import type { Notice } from "@/components/notifications";

const SHOWN = 20;

/** The newest notifications of the signed-in person. Proposals they can't open any more are left out. */
export async function GET() {
  if (!(await getMember())) return answer(401, "You've been signed out.");
  const supabase = await createClient();
  // Every open app asks this once a minute, so it is also where a send that was cut off, or a review that waits too long, gets noticed.
  const [settled, reminded] = await Promise.all([supabase.rpc("settle_deliveries"), supabase.rpc("remind_reviews")]);
  if (settled.error) console.error("Settling unfinished emails failed", settled.error);
  if (reminded.error) console.error("Reminding about waiting reviews failed", reminded.error);
  after(() => sendAlerts(supabase));              // the same minute covers those, and alerts that didn't leave the first time
  const list = () => supabase.from("notifications").select("id, kind, actor_email, created_at, read_at, proposal_id, proposals!inner(company_name)", { count: "exact" });
  const [newest, unread] = await Promise.all([list().order("id", { ascending: false }).limit(SHOWN), list().is("read_at", null).limit(1)]);
  const error = newest.error ?? unread.error;
  if (error || !newest.data) {
    console.error("Loading notifications failed", error);
    return answer(503, "Notifications couldn't be loaded.");
  }
  const notices = newest.data.map((n): Notice => ({
    id: n.id, kind: n.kind, by: n.actor_email, at: n.created_at, read: n.read_at !== null, proposal: n.proposal_id,
    company: (n.proposals as unknown as { company_name: string }).company_name,
  }));
  return Response.json({ ok: true, unread: unread.count ?? 0, notices }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Marks one proposal's notifications as read, or all of them. */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) return answer(403, "This request didn't come from the app.");
  if (!(await getMember())) return answer(401, "You've been signed out.");
  const body = z.object({ proposal: z.uuid().nullable() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return answer(400, "That request wasn't understood.");
  const { error } = await (await createClient()).rpc("read_notifications", { p_proposal_id: body.data.proposal });
  if (error) {
    console.error("Marking notifications as read failed", error);
    return answer(503, "That wasn't saved.");
  }
  return Response.json({ ok: true });
}
