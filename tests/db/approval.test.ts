// Runs against the local copy of Supabase: npm run stack, then npm run test:db
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { emptyIntake } from "@/lib/intake";

const people: Record<string, SupabaseClient> = {};
const sql = (q: string) => execFileSync("psql", ["-qtA", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
const text = Object.fromEntries(["introduction", "project_scope", "recommended_approach", "deliverables", "timeline", "pricing", "next_steps"].map((k) => [k, `Old ${k}`]));
const intake = { ...emptyIntake(), client_name: "Ada", client_email: "ada@client.example", company_name: "BrightPath" };
let id = "";

const call = async (who: string, name: string, args: Record<string, unknown>) => {
  const { data, error } = await people[who].rpc(name, args);
  if (error) throw error;
  return data;
};
const row = async () => (await people.admin.from("proposals").select("*").eq("id", id).single()).data!;
const history = async () => (await people.admin.from("reviews").select("action").eq("proposal_id", id).order("id")).data!.map((r) => r.action);
const edit = (section: string, before: string, after: string) => call("sales", "save_section", { p_proposal_id: id, p_section: section, p_old: before, p_new: after });
const submit = async (who = "sales", more = {}) => {
  const p = await row();
  return call(who, "submit_for_review", { p_proposal_id: id, p_version: p.current_version, p_lock_version: p.lock_version, p_materials: [], ...more });
};
const decide = async (p_decision: string, more = {}, who = "approver") =>
  call(who, "decide_review", { p_proposal_id: id, p_fingerprint: (await row()).review_fingerprint, p_decision, ...more });
const takeBack = (p_from: string, who = "sales") => call(who, "take_back", { p_proposal_id: id, p_from });

/** A saved draft, as if Claude had written it. */
async function made(who = "sales") {
  const { id } = await call(who, "save_intake", { p_client_key: randomUUID(), p_fields: intake });
  const { call_id } = await call(who, "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" });
  await call(who, "finish_ai_call", { p_call_id: call_id, p_sections: text, p_facts: [], p_questions: [], p_usage: {} });
  return id;
}

beforeAll(async () => {
  for (const who of ["sales", "sales2", "approver", "admin", "norole"]) {
    people[who] = createClient("http://127.0.0.1:54321", "sb_publishable_local", { auth: { persistSession: false } });
    const { error } = await people[who].auth.signInWithPassword({ email: `${who}@test.local`, password: `local-only-${who}` });
    if (error) throw error;
  }
});
beforeEach(async () => {
  sql("update public.ai_calls set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day' and status <> 'running'");
  id = await made();
});

describe("submitting", () => {
  it("locks the text and the notes while a colleague reads", async () => {
    expect((await submit()).ok).toBe(true);
    const p = await row();
    expect(p.status).toBe("in_review");
    expect((await edit("pricing", "Old pricing", "Cheaper")).code).toBe("locked");
    expect((await call("sales", "save_intake", { p_client_key: p.client_key, p_fields: { ...intake, client_email: "other@x.example" }, p_proposal_id: id, p_expected_version: p.lock_version })).code).toBe("locked");
    expect((await call("sales", "add_material", { p_proposal_id: id, p_name: "a", p_body: "b" })).code).toBe("locked");
    expect((await call("sales", "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" })).code).toBe("locked");
  });
  it("is refused when the text, notes or material changed after the app checked them", async () => {
    const p = await row();
    expect((await submit("sales", { p_version: p.current_version - 1 })).code).toBe("stale");
    expect((await submit("sales", { p_lock_version: p.lock_version - 1 })).code).toBe("stale");
    await call("sales", "add_material", { p_proposal_id: id, p_name: "notes.txt", p_body: "new" });
    expect((await submit()).code).toBe("stale");
  });
  it("is refused with a gap left open, even when the app is skipped", async () => {
    await edit("pricing", "Old pricing", "[To confirm: price]");
    expect((await submit()).code).toBe("not_ready");
  });
  it("is refused while Claude is writing, before a draft, and for anyone but the owner", async () => {
    for (const [who, code] of [["sales2", "not_found"], ["admin", "not_found"], ["approver", "not_allowed"], ["norole", "not_allowed"]]) {
      expect((await submit(who)).code, who).toBe(code);
    }
    await call("sales", "start_ai_call", { p_proposal_id: id, p_purpose: "draft", p_section: null, p_model: "m" });
    expect((await submit()).code).toBe("busy");
    id = (await call("sales", "save_intake", { p_client_key: randomUUID(), p_fields: intake })).id;
    expect((await submit()).code).toBe("no_draft");
  });
  it("counts once when clicked twice", async () => {
    const p = await row();
    const same = { p_version: p.current_version, p_lock_version: p.lock_version };
    const results = await Promise.all([submit("sales", same), submit("sales", same)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await history()).toEqual(["submitted"]);
  });
});

describe("deciding", () => {
  it("ties an approval to the exact version", async () => {
    await submit();
    expect((await decide("approved")).ok).toBe(true);
    const p = await row();
    expect(p).toMatchObject({ status: "approved", approved_version: 1 });
    expect(p.approved_fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect((await edit("pricing", "Old pricing", "Cheaper")).code).toBe("locked");
  });
  it("nobody approves their own, and salespeople can't approve at all", async () => {
    await submit();
    for (const who of ["sales", "sales2", "norole"]) expect((await decide("approved", {}, who)).code, who).toBe("not_allowed");
    id = await made("admin");
    await submit("admin");
    expect((await decide("approved", {}, "admin")).code).toBe("own_proposal");
    expect((await decide("approved")).ok).toBe(true);
  });
  it("refuses a decision about text that was taken back, changed and submitted again", async () => {
    await submit();
    const seen = (await row()).review_fingerprint;
    await takeBack("in_review");
    expect((await decide("approved", { p_fingerprint: seen })).code).toBe("not_found");
    await edit("pricing", "Old pricing", "Double the price");
    await submit();
    expect((await decide("approved", { p_fingerprint: seen })).code).toBe("stale");
    expect((await row()).status).toBe("in_review");
  });
  it("refuses if the text was changed behind the app's back", async () => {
    await submit();
    sql(`update public.proposals set client_email = 'thief@x.example' where id = '${id}'`);
    expect((await decide("approved")).code).toBe("stale");
  });
  it("counts a repeated decision once", async () => {
    await submit();
    const p_fingerprint = (await row()).review_fingerprint;
    const results = await Promise.all([decide("approved", { p_fingerprint }), decide("approved", { p_fingerprint })]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await history()).toEqual(["submitted", "approved"]);
  });
  it("needs a reason for changes, keeps notes per section and drops made-up ones", async () => {
    await submit();
    expect((await decide("changes_requested", { p_comment: "  ", p_notes: { pricing: " " } })).code).toBe("needs_comment");
    expect((await decide("changes_requested", { p_notes: { pricing: " Add VAT ", secret: "x" } })).ok).toBe(true);
    const { data } = await people.sales.from("reviews").select("notes, actor_email").eq("proposal_id", id).eq("action", "changes_requested").single();
    expect(data).toEqual({ notes: { pricing: "Add VAT" }, actor_email: "approver@test.local" });
    expect((await edit("pricing", "Old pricing", "With VAT")).ok).toBe(true);
    expect((await submit()).ok).toBe(true);
  });
  it("lets an approver change their mind before it is sent, but not after", async () => {
    await submit();
    await decide("approved");
    sql(`update public.proposals set status = 'sent' where id = '${id}'`);
    expect((await decide("changes_requested", { p_comment: "Wait" })).code).toBe("not_in_review");
    sql(`update public.proposals set status = 'approved' where id = '${id}'`);
    expect((await decide("changes_requested", { p_comment: "Wait" })).ok).toBe(true);
    expect(await row()).toMatchObject({ status: "changes_requested", approved_version: null, approved_fingerprint: null });
  });
});

describe("taking it back", () => {
  it("cancels an approval, and only the owner can", async () => {
    await submit();
    await decide("approved");
    expect((await takeBack("approved", "sales2")).code).toBe("not_found");
    expect((await takeBack("approved", "approver")).code).toBe("not_allowed");
    expect((await takeBack("approved")).ok).toBe(true);
    expect(await row()).toMatchObject({ status: "draft", approved_version: null, approved_fingerprint: null });
    expect(await history()).toEqual(["submitted", "approved", "reopened"]);
  });
  it("doesn't throw away an approval that arrived a moment earlier", async () => {
    await submit();
    await decide("approved");
    expect((await takeBack("in_review")).code).toBe("not_in_review");
    expect((await row()).status).toBe("approved");
  });
  it("keeps open change requests in view", async () => {
    await submit();
    await decide("changes_requested", { p_comment: "Shorter" });
    await submit();
    await takeBack("in_review");
    expect((await row()).status).toBe("changes_requested");
  });
  it("can't pull back something already sent", async () => {
    await submit();
    sql(`update public.proposals set status = 'sent' where id = '${id}'`);
    expect((await takeBack("approved")).code).toBe("not_approved");
  });
});

it("nobody can write a review directly, and strangers can't read one", async () => {
  await submit();
  const { error } = await people.approver.from("reviews").insert({ proposal_id: id, version_number: 1, action: "approved", fingerprint: "x", actor_id: randomUUID() });
  expect(error?.code).toBe("42501");
  expect((await people.approver.from("proposals").update({ status: "approved" }).eq("id", id)).error?.code).toBe("42501");
  expect((await people.sales2.from("reviews").select("id").eq("proposal_id", id)).data).toEqual([]);
  expect((await people.approver.from("reviews").select("id").eq("proposal_id", id)).data).toHaveLength(1);
});
