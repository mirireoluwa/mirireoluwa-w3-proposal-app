// The email to the client. Runs against the local copy of Supabase: npm run stack, then npm run test:db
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
const back = (from: string) => call("sales", "take_back", { p_proposal_id: id, p_from: from });
const resolve = (arrived: boolean, who = "sales") => call(who, "resolve_delivery", { p_proposal_id: id, p_arrived: arrived });
const status = async () => (await row()).status;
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
  sql("update public.deliveries set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day'");
  sql("update public.ai_calls set started_at = started_at - interval '2 days'");
  id = (await call("sales", "save_intake", { p_client_key: randomUUID(), p_fields: intake })).id;
  const { call_id } = await call("sales", "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" });
  await call("sales", "finish_ai_call", { p_call_id: call_id, p_sections: text, p_facts: [], p_questions: [], p_usage: {} });
});

it("sends nothing before approval, or if anything changed since", async () => {
  expect(await start()).toEqual({ ok: false, code: "not_approved" });
  await approve();
  expect(await call("sales", "start_delivery", { p_proposal_id: id, p_fingerprint: "old" })).toEqual({ ok: false, code: "stale" });
  sql(`update public.proposals set client_email = 'thief@evil.example' where id = '${id}'`);
  expect(await start()).toEqual({ ok: false, code: "not_approved" });
  expect(sql(`select count(*) from public.deliveries where proposal_id = '${id}'`)).toBe("0");
});

it("claims one send, however many times it is asked for at once", async () => {
  await approve();
  const all = await Promise.all([start(), start(), start(), start(), start()]);
  expect(all.filter((a) => a.ok)).toHaveLength(1);
  expect(all.filter((a) => !a.ok).every((a) => a.code === "sending")).toBe(true);
  const { delivery_id, token, client_email } = all.find((a) => a.ok);
  expect(client_email).toBe("ada@client.example");
  expect((await open(token)).company_name).toBe("BrightPath");
  await finish(delivery_id, "sent");
  expect(await status()).toBe("sent");
  expect(await start()).toEqual({ ok: false, code: "already_sent" });
  expect((await open(token)).company_name).toBe("BrightPath");
});

it("can be tried again after a clear failure, with the same link", async () => {
  await approve();
  const first = await start();
  await finish(first.delivery_id, "failed");
  expect(await status()).toBe("send_failed");
  const second = await start();
  expect(second.token).toBe(first.token);
  expect(second.delivery_id).not.toBe(first.delivery_id);
  // A late answer about the first try changes nothing.
  expect(await finish(first.delivery_id, "sent")).toEqual({ ok: false, code: "not_sending" });
  expect(await status()).toBe("sending");
});

it("never sends again by itself when the outcome is unknown", async () => {
  await approve();
  const { delivery_id } = await start();
  await finish(delivery_id, "unconfirmed");
  expect(await start()).toEqual({ ok: false, code: "unconfirmed" });
  expect(await back("send_unconfirmed")).toMatchObject({ ok: false });
  expect(await resolve(true, "sales2")).toMatchObject({ code: "not_found" });
  expect(await resolve(true, "approver")).toMatchObject({ code: "not_allowed" });
  expect(await resolve(false)).toEqual({ ok: true });
  expect(await resolve(true)).toEqual({ ok: false, code: "not_unconfirmed" });
  const again = await start();
  await finish(again.delivery_id, "unconfirmed");
  await resolve(true);
  expect(await status()).toBe("sent");
});

it("marks a send that was cut off as not confirmed, and accepts a late answer", async () => {
  await approve();
  const { delivery_id } = await start();
  await call("sales", "settle_deliveries", {});
  expect(await status()).toBe("sending");                       // still in time
  sql(`update public.deliveries set started_at = now() - interval '3 minutes' where id = '${delivery_id}'`);
  await call("norole", "settle_deliveries", {});
  expect(await status()).toBe("sending");
  await Promise.all([call("approver", "settle_deliveries", {}), call("sales", "settle_deliveries", {})]);
  expect(await status()).toBe("send_unconfirmed");
  expect(sql(`select count(*) from public.events where proposal_id = '${id}' and severity = 'warning'`)).toBe("1");
  await finish(delivery_id, "sent");
  expect(await status()).toBe("sent");
});

it("can be revised after it was sent: the old link closes, and the new approval sends one new email", async () => {
  await approve();
  const first = await start();
  expect(await back("sending")).toMatchObject({ ok: false, code: "sending" });
  await finish(first.delivery_id, "sent");
  expect(await back("sent")).toEqual({ ok: true });
  expect(await status()).toBe("draft");
  await approve();                                               // the very same text
  expect(await open(first.token)).toBeNull();
  const second = await start();
  expect(second.token).not.toBe(first.token);
  await finish(second.delivery_id, "sent");
  expect(sql(`select count(*) from public.deliveries where proposal_id = '${id}' and status = 'sent'`)).toBe("2");
});

it("keeps the approver from changing their mind once it is on its way", async () => {
  await approve();
  const print = (await row()).approved_fingerprint;
  await start();
  expect(await call("approver", "decide_review", { p_proposal_id: id, p_fingerprint: print, p_decision: "changes_requested", p_comment: "Wait" })).toEqual({ ok: false, code: "not_in_review" });
});

it("lets only the salesperson send, and shows technical detail to nobody", async () => {
  await approve();
  for (const who of ["sales2", "admin"]) expect(await start(who)).toMatchObject({ ok: false });
  for (const who of ["approver", "norole"]) expect(await call(who, "start_delivery", { p_proposal_id: id, p_fingerprint: "x" })).toEqual({ ok: false, code: "not_allowed" });
  const { delivery_id } = await start();
  expect(await finish(delivery_id, "sent", "sales2")).toEqual({ ok: false, code: "not_found" });
  await finish(delivery_id, "failed");
  expect((await people.sales2.from("deliveries").select("id").eq("proposal_id", id)).data).toEqual([]);
  expect((await people.approver.from("deliveries").select("status").eq("proposal_id", id)).data).toEqual([{ status: "failed" }]);
  expect((await people.sales.from("deliveries").insert({})).error).not.toBeNull();
  expect((await people.visitor.from("deliveries").select("id")).error).not.toBeNull();
  expect((await people.sales.from("events").select("detail")).error).not.toBeNull();
});

it("stops at 50 emails a day for the whole team", async () => {
  await approve();
  const { delivery_id } = await start();
  await finish(delivery_id, "failed");
  sql(`insert into public.deliveries (proposal_id, share_id, version_number, fingerprint, recipient, status, actor_id)
    select proposal_id, share_id, version_number, fingerprint, recipient, 'failed', actor_id from public.deliveries, generate_series(1, 49) where id = '${delivery_id}'`);
  expect(await start()).toEqual({ ok: false, code: "limit_mail" });
  expect(await status()).toBe("send_failed");
});
