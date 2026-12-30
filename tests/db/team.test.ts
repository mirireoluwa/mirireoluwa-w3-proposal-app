// Handing over, reminders, the client's answer, deleting and sorting. Needs the local copy of Supabase: npm run stack, then npm run test:db
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { emptyIntake } from "@/lib/intake";

const people: Record<string, SupabaseClient> = {};
const ids: Record<string, string> = {};
const sql = (q: string) => execFileSync("psql", ["-qtA", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
const text = Object.fromEntries(["introduction", "project_scope", "recommended_approach", "deliverables", "timeline", "pricing", "next_steps"].map((k) => [k, `Old ${k}`]));
let id = "";
let company = "";
const intake = () => ({ ...emptyIntake(), client_name: "Ada", client_email: `ada@${company.toLowerCase()}.example`, company_name: company, client_needs_summary: "Secret note" });

const call = async (who: string, name: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await people[who].rpc(name, args);
  if (error) throw error;
  return data;
};
const row = async () => (await people.admin.from("proposals").select("*").eq("id", id).single()).data!;
const hand = (to: string, who = "sales") => call(who, "hand_over", { p_proposal_id: id, p_to: ids[to] });
const say = (outcome: string | null, who = "sales", note = "") => call(who, "record_outcome", { p_proposal_id: id, p_outcome: outcome, p_note: note });
const remove = (who = "sales") => call(who, "delete_proposal", { p_proposal_id: id });
const submit = async () => { const p = await row(); return call("sales", "submit_for_review", { p_proposal_id: id, p_version: p.current_version, p_lock_version: p.lock_version, p_materials: [] }); };
const approve = async (who = "approver") => { await submit(); return call(who, "decide_review", { p_proposal_id: id, p_fingerprint: (await row()).review_fingerprint, p_decision: "approved" }); };
const send = async () => {
  await approve();
  const { delivery_id } = await call("sales", "start_delivery", { p_proposal_id: id, p_fingerprint: (await row()).approved_fingerprint });
  return () => call("sales", "finish_delivery", { p_delivery_id: delivery_id, p_outcome: "sent", p_reason: "" });
};
const news = async (who: string) => (await people[who].from("notifications").select("kind").eq("proposal_id", id).order("id")).data!.map((n) => n.kind);
const weekend = [6, 7].includes(Number(sql("select extract(isodow from now() at time zone 'Africa/Lagos')")));

beforeAll(async () => {
  for (const who of ["visitor", "sales", "sales2", "approver", "admin", "norole"]) {
    people[who] = createClient("http://127.0.0.1:54321", "sb_publishable_local", { auth: { persistSession: false } });
    if (who === "visitor") continue;
    const { data, error } = await people[who].auth.signInWithPassword({ email: `${who}@test.local`, password: `local-only-${who}` });
    if (error) throw error;
    ids[who] = data.user.id;
  }
});
beforeEach(async () => {
  sql("update public.deliveries set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day'");
  sql("update public.ai_calls set started_at = started_at - interval '2 days'");
  company = `Team${randomUUID().slice(0, 8)}`;
  id = (await call("sales", "save_intake", { p_client_key: randomUUID(), p_fields: intake() })).id;
  const { call_id } = await call("sales", "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" });
  await call("sales", "finish_ai_call", { p_call_id: call_id, p_sections: text, p_facts: [], p_questions: [], p_usage: { cost_usd: 0.01 } });
});

it("hands a proposal to a colleague, who hears about it, and the first owner loses it", async () => {
  expect(await hand("sales2")).toEqual({ ok: true });
  expect((await row()).owner_id).toBe(ids.sales2);
  expect(await news("sales2")).toEqual(["handed_over"]);
  expect((await people.sales.from("proposals").select("id").eq("id", id)).data).toEqual([]);
  expect(await hand("sales")).toMatchObject({ code: "not_found" });              // no longer theirs to give
  expect(await hand("sales", "admin")).toEqual({ ok: true });                     // an admin can, when someone has left
});
it("refuses a handover to someone who can't write proposals, or by someone who may not", async () => {
  for (const who of ["approver", "norole"]) expect(await hand(who)).toMatchObject({ code: "bad_colleague" });
  expect(await hand("sales2", "sales2")).toMatchObject({ code: "not_found" });
  expect(await hand("sales2", "approver")).toMatchObject({ code: "not_allowed" });
  expect((await people.visitor.rpc("hand_over", { p_proposal_id: id, p_to: ids.sales2 })).error).not.toBeNull();
});
it("keeps an approval through a handover, but never lets someone send what they approved", async () => {
  await approve("admin");
  expect(await hand("admin")).toMatchObject({ code: "own_approval" });
  expect(await hand("sales2")).toEqual({ ok: true });
  const p = await row();
  expect(p.status).toBe("approved");
  expect(await call("sales2", "start_delivery", { p_proposal_id: id, p_fingerprint: p.approved_fingerprint })).toMatchObject({ ok: true });
});
it("doesn't hand over or delete while an email is on its way or Claude is writing", async () => {
  const { call_id } = await call("sales", "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" });
  expect(await hand("sales2")).toMatchObject({ code: "busy" });
  expect(await remove()).toMatchObject({ code: "busy" });
  await call("sales", "finish_ai_call", { p_call_id: call_id, p_sections: text, p_facts: [], p_questions: [], p_usage: {} });
  await send();
  expect(await hand("sales2")).toMatchObject({ code: "sending" });
  expect(await remove("admin")).toMatchObject({ code: "sending" });
});
it("lists only colleagues who can take a proposal, and only for people who can give one", async () => {
  const emails = (await call("sales", "colleagues")).map((c: { email: string }) => c.email);
  expect(emails).toEqual(expect.arrayContaining(["admin@test.local", "sales2@test.local"]));
  expect(emails).not.toContain("approver@test.local");
  for (const who of ["approver", "norole"]) expect(await call(who, "colleagues")).toEqual([]);
});

it("says which colleague already has this client, and nothing else", async () => {
  const twin = (who = "sales") => call(who, "client_with_colleague", { p_proposal_id: id });
  expect(await twin()).toBeNull();
  const other = await call("sales2", "save_intake", { p_client_key: randomUUID(), p_fields: { ...intake(), client_email: "someone@else.example", company_name: `${company.toUpperCase()} Ltd.` } });
  expect(await twin()).toBe("sales2@test.local");
  for (const who of ["sales2", "approver", "norole"]) expect(await twin(who)).toBeNull();     // not for a draft they can't open
  sql(`update public.proposals set updated_at = now() - interval '1 year' where id = '${other.id}'`);
  expect(await twin()).toBeNull();
});

it.skipIf(weekend)("reminds the approvers once a day, three times at most, until someone decides", async () => {
  await submit();
  const late = (hours: number) => sql(`update public.reviews set created_at = created_at - interval '${hours} hours' where proposal_id = '${id}'; update public.events set created_at = created_at - interval '${hours} hours' where proposal_id = '${id}'`);
  await call("sales", "remind_reviews");
  expect(await news("approver")).toEqual(["submitted"]);
  const reminders = () => Number(sql(`select count(*) from public.events where proposal_id = '${id}' and step = 'reminder' and severity = 'warning'`));
  for (const expected of [1, 2, 3, 3]) {
    late(25);
    await call("sales", "remind_reviews");
    await call("approver", "remind_reviews");
    expect(reminders()).toBe(expected);
  }
  expect(await news("approver")).toEqual(["reminder"]);
  expect(await news("sales")).toEqual([]);
  expect(sql(`select app.worth_alert(e) from public.events e where proposal_id = '${id}' and step = 'reminder' limit 1`)).toBe("t");
  expect(sql(`select count(*) from public.events where proposal_id = '${id}' and step = 'reminder' and message like '%${company}%'`)).toBe("0");
  await call("approver", "decide_review", { p_proposal_id: id, p_fingerprint: (await row()).review_fingerprint, p_decision: "approved" });
  expect(await news("approver")).toEqual([]);
});

it("records the client's answer only once it is sent, and forgets it when the proposal is reopened", async () => {
  expect(await say("accepted")).toMatchObject({ code: "not_sent" });
  await (await send())();
  for (const who of ["sales2", "approver"]) expect((await say("accepted", who)).ok).toBe(false);
  expect(await say("declined", "sales", " Too dear ")).toEqual({ ok: true });
  expect(await row()).toMatchObject({ outcome: "declined", outcome_note: "Too dear" });
  await say(null);
  expect(await row()).toMatchObject({ outcome: null, outcome_note: "" });
  await say("accepted");
  await say("accepted");
  expect(sql(`select count(*) from public.events where proposal_id = '${id}' and message = 'The client said yes'`)).toBe("1");
  await call("sales", "take_back", { p_proposal_id: id, p_from: "sent" });
  expect(await row()).toMatchObject({ outcome: null });
});

it("deletes everything about the client, and still counts the request towards the daily limit", async () => {
  sql(`insert into public.source_materials (proposal_id, name, body, body_hash) values ('${id}', 'Old.txt', 'Secret material', 'x')`);
  const used = () => sql(`select count(*), sum(cost_usd) from public.ai_calls where actor_id = '${ids.sales}'`);
  const before = used();
  expect(await remove("sales2")).toMatchObject({ code: "not_found" });
  expect(await remove("approver")).toMatchObject({ code: "not_allowed" });
  expect(await remove()).toEqual({ ok: true });
  for (const table of ["proposals where id", "proposal_versions where proposal_id", "source_materials where proposal_id", "events where proposal_id", "notifications where proposal_id", "ai_calls where proposal_id"])
    expect(sql(`select count(*) from public.${table} = '${id}'`)).toBe("0");
  expect(used()).toBe(before);
  expect(sql(`select count(*) from public.ai_calls where inputs::text like '%${company}%'`)).toBe("0");
  expect(await remove()).toMatchObject({ code: "not_found" });
});
it("lets only an admin delete what a client may have seen, and it closes the link", async () => {
  await submit();
  expect(await remove()).toMatchObject({ code: "locked" });
  await call("sales", "take_back", { p_proposal_id: id, p_from: "in_review" });
  await (await send())();
  const token = sql(`select token from public.shares where proposal_id = '${id}'`);
  const mails = sql("select count(*) from public.deliveries");
  expect(await remove()).toMatchObject({ code: "admin_deletes" });
  await call("sales", "take_back", { p_proposal_id: id, p_from: "sent" });
  expect(await remove()).toMatchObject({ code: "admin_deletes" });                // reopening it is no way around that
  expect(await remove("admin")).toEqual({ ok: true });
  expect(await call("visitor", "open_share", { p_token: token })).toBeNull();
  expect(sql("select count(*) from public.deliveries")).toBe(mails);
  expect(sql(`select count(*) from public.deliveries where recipient like '%${company.toLowerCase()}%'`)).toBe("0");
});

it("reads the first amount of a price for sorting", () => {
  const read = (price: string) => sql(`select app.price_currency('${price}') || ' ' || trim_scale(app.price_amount('${price}'))`);
  expect(["₦4,500,000", "₦2m to ₦3m", "$5,000", "6 months at ₦250,000", "450k", "USD 12.5 million", "To be agreed", ""].map(read))
    .toEqual(["1 4500000", "1 2000000", "2 5000", "1 250000", "1 450000", "2 12500000", "", ""]);
});
