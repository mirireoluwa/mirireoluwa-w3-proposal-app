// Who hears about what. Runs against the local copy of Supabase: npm run stack, then npm run test:db
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { emptyIntake } from "@/lib/intake";

const people: Record<string, SupabaseClient> = {};
const sql = (q: string) => execFileSync("psql", ["-qtA", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
const text = Object.fromEntries(["introduction", "project_scope", "recommended_approach", "deliverables", "timeline", "pricing", "next_steps"].map((k) => [k, `Old ${k}`]));
const intake = { ...emptyIntake(), client_name: "Ada", client_email: "ada@client.example", company_name: "BrightPath", client_needs_summary: "Secret note" };
let id = "";

const call = async (who: string, name: string, args: Record<string, unknown>) => {
  const { data, error } = await people[who].rpc(name, args);
  if (error) throw error;
  return data;
};
const row = async () => (await people.admin.from("proposals").select("*").eq("id", id).single()).data!;
const start = async (who = "sales") => call(who, "start_delivery", { p_proposal_id: id, p_fingerprint: (await row()).approved_fingerprint });
const finish = (delivery: string, outcome: string, who = "sales") => call(who, "finish_delivery", { p_delivery_id: delivery, p_outcome: outcome, p_reason: "Because.", p_detail: "550 secret" });
const resolve = (arrived: boolean, who = "sales") => call(who, "resolve_delivery", { p_proposal_id: id, p_arrived: arrived });
const status = async () => (await row()).status;
const approve = async () => {
  const p = await row();
  await call("sales", "submit_for_review", { p_proposal_id: id, p_version: p.current_version, p_lock_version: p.lock_version, p_materials: [] });
  return call("approver", "decide_review", { p_proposal_id: id, p_fingerprint: (await row()).review_fingerprint, p_decision: "approved" });
};

beforeAll(async () => {
  const connect = () => createClient("http://127.0.0.1:54321", "sb_publishable_local", { auth: { persistSession: false } });
  people.visitor = connect();
  for (const who of ["sales", "sales2", "approver", "admin", "norole"]) {
    people[who] = connect();
    const { error } = await people[who].auth.signInWithPassword({ email: `${who}@test.local`, password: `local-only-${who}` });
    if (error) throw error;
  }
});
beforeEach(async () => {
  sql("update public.deliveries set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day'");
  sql("update public.ai_calls set started_at = started_at - interval '2 days'");
  id = (await call("sales", "save_intake", { p_client_key: randomUUID(), p_fields: intake })).id;
  const { call_id } = await call("sales", "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" });
  await call("sales", "finish_ai_call", { p_call_id: call_id, p_sections: text, p_facts: [], p_questions: [], p_usage: {} });
});

const news = async (who: string) => (await people[who].from("notifications").select("kind, read_at").eq("proposal_id", id).order("id")).data!.map((n) => (n.read_at ? `${n.kind} (read)` : n.kind));
const submit = async () => {
  const p = await row();
  return call("sales", "submit_for_review", { p_proposal_id: id, p_version: p.current_version, p_lock_version: p.lock_version, p_materials: [] });
};

it("tells the approvers when a proposal is waiting, and the salesperson what they decided", async () => {
  await submit();
  expect(await news("approver")).toEqual(["submitted"]);
  expect(await news("admin")).toEqual(["submitted"]);
  expect(await news("sales")).toEqual([]);                         // never about your own step
  await call("approver", "decide_review", { p_proposal_id: id, p_fingerprint: (await row()).review_fingerprint, p_decision: "changes_requested", p_comment: "Shorter" });
  expect(await news("sales")).toEqual(["changes_requested"]);
  expect(await news("admin")).toEqual([]);                         // a colleague already dealt with it
  await submit();
  expect(await news("approver")).toEqual(["submitted"]);
  expect(await news("sales2")).toEqual([]);
  expect(await news("norole")).toEqual([]);
});

it("takes the notice away when the proposal is taken back", async () => {
  await submit();
  await call("sales", "take_back", { p_proposal_id: id, p_from: "in_review" });
  expect(await news("approver")).toEqual([]);
});

it("tells the approver that it was sent, and the salesperson when nobody knows", async () => {
  await approve();
  const { delivery_id } = await start();
  await finish(delivery_id, "unconfirmed");
  expect(await news("sales")).toEqual(["approved", "unconfirmed"]);
  await resolve(true);
  expect(await news("approver")).toEqual(["sent"]);
});

it("marks only your own as read, and lets nobody write one", async () => {
  await submit();
  await call("approver", "read_notifications", { p_proposal_id: id });
  expect(await news("approver")).toEqual(["submitted (read)"]);
  expect(await news("admin")).toEqual(["submitted"]);
  await call("admin", "read_notifications", {});
  expect(await news("admin")).toEqual(["submitted (read)"]);
  expect((await people.sales.from("notifications").insert({ kind: "sent" })).error).not.toBeNull();
  expect((await people.visitor.from("notifications").select("id")).error).not.toBeNull();
});

it("never stops a review when a notification can't be made", async () => {
  sql("alter table public.notifications add constraint broken check (kind <> 'submitted') not valid");
  try {
    expect(await submit()).toEqual({ ok: true });
    expect(await status()).toBe("in_review");
    expect(sql(`select count(*) from public.events where proposal_id = '${id}' and step = 'notifications'`)).toBe("1");
  } finally { sql("alter table public.notifications drop constraint broken"); }
});
