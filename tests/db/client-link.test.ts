// The private client link. Runs against the local copy of Supabase: npm run stack, then npm run test:db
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
const make = (who = "sales") => call(who, "create_share", { p_proposal_id: id });
const open = (token: string, who = "visitor") => call(who, "open_share", { p_token: token });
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
  sql("update public.ai_calls set started_at = started_at - interval '2 days'");
  id = (await call("sales", "save_intake", { p_client_key: randomUUID(), p_fields: intake })).id;
  const { call_id } = await call("sales", "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" });
  await call("sales", "finish_ai_call", { p_call_id: call_id, p_sections: text, p_facts: [], p_questions: [], p_usage: {} });
});

it("makes no link before approval, not even while a colleague is reading", async () => {
  expect(await make()).toEqual({ ok: false, code: "not_approved" });
  const p = await row();
  await call("sales", "submit_for_review", { p_proposal_id: id, p_version: p.current_version, p_lock_version: p.lock_version, p_materials: [] });
  expect(await make()).toEqual({ ok: false, code: "not_approved" });
});

it("shows a visitor the approved text and nothing private", async () => {
  await approve();
  const { token } = await make();
  expect(token).toMatch(/^[0-9a-f]{64}$/);
  const seen = await open(token);
  expect(seen.sections).toEqual(text);
  expect(Object.keys(seen).sort()).toEqual(["client_name", "company_name", "date_of_call", "salesperson_name", "sections"]);
  expect(JSON.stringify(seen)).not.toMatch(/Secret note|client\.example/);
});

it("gives one link, however many times it is asked for at once", async () => {
  await approve();
  const made = await Promise.all([make(), make(), make(), make()]);
  expect(new Set(made.map((m) => m.token)).size).toBe(1);
});

it("stops working the moment the approval is cancelled, and the old link never comes back", async () => {
  await approve();
  const { token } = await make();
  await call("sales", "take_back", { p_proposal_id: id, p_from: "approved" });
  expect(await open(token)).toBeNull();
  await call("sales", "save_section", { p_proposal_id: id, p_section: "pricing", p_old: text.pricing, p_new: "New price" });
  await approve();
  expect(await open(token)).toBeNull();
  const next = await make();
  expect(next.token).not.toBe(token);
  expect((await open(next.token)).sections.pricing).toBe("New price");
});

it("stops working if anything changes behind the app's back", async () => {
  await approve();
  const { token } = await make();
  sql(`update public.proposals set client_name = 'Someone else' where id = '${id}'`);
  expect(await open(token)).toBeNull();
});

it("can be closed, runs out, and is replaced by a new one", async () => {
  await approve();
  const first = (await make()).token;
  await call("sales", "close_share", { p_proposal_id: id });
  expect(await open(first)).toBeNull();
  const second = (await make()).token;
  sql(`update public.shares set expires_at = now() - interval '1 second' where token = '${second}'`);
  expect(await open(second)).toBeNull();
  expect((await open((await make()).token)).company_name).toBe("BrightPath");
});

it("lets only the person who sends it make, see or close the link", async () => {
  await approve();
  for (const who of ["sales2", "admin"]) expect(await make(who)).toMatchObject({ ok: false, code: "not_found" });
  for (const who of ["approver", "norole"]) expect(await make(who)).toMatchObject({ ok: false, code: "not_allowed" });
  await make();
  for (const who of ["sales2", "approver", "norole"]) expect((await people[who].from("shares").select("token").eq("proposal_id", id)).data).toEqual([]);
  expect((await people.visitor.from("shares").select("token")).error).not.toBeNull();
  expect(await call("sales2", "close_share", { p_proposal_id: id })).toMatchObject({ ok: false });
  expect((await people.visitor.rpc("create_share", { p_proposal_id: id })).error).not.toBeNull();
});

it("answers the same for every wrong link", async () => {
  for (const token of ["", "x", "0".repeat(64), "' or 1=1 --"]) expect(await open(token)).toBeNull();
});

it("logs a client's problem once an hour, only for a real link, and in the app's own words", async () => {
  await approve();
  const { token } = await make();
  const tell = (t: string, kind = "pdf") => call("visitor", "report_client_problem", { p_token: t, p_kind: kind, p_detail: "x".repeat(9000) });
  const logged = () => sql(`select message || ':' || char_length(detail) from public.events where proposal_id = '${id}' and severity = 'error' order by id`);
  await tell("0".repeat(64)); await tell(token, "anything else");
  expect(logged()).toBe("");
  await Promise.all([tell(token), tell(token), tell(token)]);
  await tell(token, "page");
  expect(logged()).toBe("A client couldn't download the PDF of their proposal.:500\nA client couldn't open their proposal.:500");
});
