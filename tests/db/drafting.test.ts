// Runs against the local copy of Supabase: npm run stack, then npm run test:db
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { emptyIntake } from "@/lib/intake";

const people: Record<string, SupabaseClient> = {};
const sql = (q: string) => execFileSync("psql", ["-qtA", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
const text = Object.fromEntries(["introduction", "project_scope", "recommended_approach", "deliverables", "timeline", "pricing", "next_steps"].map((k) => [k, `Old ${k}`]));
const usage = { model: "claude-sonnet-5-6", input_tokens: 1000, output_tokens: 500, cost_usd: 0.007, duration_ms: 1200 };
let id = "";

const call = async (who: string, name: string, args: Record<string, unknown>) => {
  const { data, error } = await people[who].rpc(name, args);
  if (error) throw error;
  return data;
};
const start = (p_section: string | null = null, who = "sales") =>
  call(who, "start_ai_call", { p_proposal_id: id, p_purpose: p_section ? "rewrite" : "draft", p_section, p_model: "claude-sonnet-5-6" });
const finish = (p_call_id: string, p_sections: object | null = text, more = {}, who = "sales") =>
  call(who, "finish_ai_call", { p_call_id, p_sections, p_facts: [], p_questions: [], p_usage: usage, ...more });
const edit = (p_section: string, p_old: string, p_new: string, who = "sales") => call(who, "save_section", { p_proposal_id: id, p_section, p_old, p_new });
const current = async () => (await people.sales.from("proposal_versions").select("*").eq("proposal_id", id).order("number", { ascending: false }).limit(1).single()).data;
const draft = async () => finish((await start()).call_id);

beforeAll(async () => {
  for (const who of ["sales", "sales2", "approver", "admin", "norole"]) {
    people[who] = createClient("http://127.0.0.1:54321", "sb_publishable_local", { auth: { persistSession: false } });
    const { error } = await people[who].auth.signInWithPassword({ email: `${who}@test.local`, password: `local-only-${who}` });
    if (error) throw error;
  }
});
beforeEach(async () => {
  sql("update public.ai_calls set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day' and status <> 'running'");
  id = (await call("sales", "save_intake", { p_client_key: randomUUID(), p_fields: { ...emptyIntake(), client_name: "Ada" } })).id;
});

describe("asking Claude", () => {
  it("starts one call when five arrive at once", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => start()));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => r.code === "busy")).toHaveLength(4);
  });
  it("saves the text once, even if the answer is reported twice", async () => {
    const { call_id } = await start();
    const results = await Promise.all([finish(call_id), finish(call_id)]);
    expect(results.map((r) => r.ok).sort()).toEqual([false, true]);
    expect((await current()).number).toBe(1);
  });
  it("records a failure with its cost, keeps the old text and frees the proposal", async () => {
    await draft();
    const { call_id } = await start();
    await finish(call_id, null, { p_error_code: "overloaded", p_message: "Claude is busy", p_detail: "529" });
    expect((await current()).number).toBe(1);
    const { data } = await people.sales.from("ai_calls").select("status, error_code, cost_usd").eq("id", call_id).single();
    expect(data).toEqual({ status: "failed", error_code: "overloaded", cost_usd: 0.007 });
    const { data: events } = await people.sales.from("events").select("severity, message").eq("proposal_id", id).order("id", { ascending: false }).limit(1);
    expect(events).toEqual([{ severity: "error", message: "Claude is busy" }]);
    expect((await start()).ok).toBe(true);
  });
  it("lets go of a call that never reported back", async () => {
    const { call_id } = await start();
    sql(`update public.ai_calls set started_at = now() - interval '6 minutes' where id = '${call_id}'`);
    expect((await start()).ok).toBe(true);
    expect((await finish(call_id)).code).toBe("not_running");
  });
  it("stops at 30 requests a day for one person", async () => {
    sql(`insert into public.ai_calls (proposal_id, actor_id, purpose, model, status, inputs)
      select '${id}', owner_id, 'draft', 'm', 'ok', '{}' from public.proposals, generate_series(1, 30) where id = '${id}'`);
    expect((await start()).code).toBe("limit_person");
  });
  it("refuses a rewrite before there is a draft, or of a made-up section", async () => {
    expect((await start("pricing")).code).toBe("no_draft");
    await draft();
    expect((await start("secret")).code).toBe("no_draft");
  });
  it("refuses a draft with a section missing", async () => {
    const { call_id } = await start();
    await expect(finish(call_id, { ...text, pricing: undefined })).rejects.toMatchObject({ code: "23514" });
  });
});

describe("one section at a time", () => {
  it("rewrites one section and keeps an edit made to another meanwhile", async () => {
    await draft();
    const { call_id } = await start("pricing");
    await edit("timeline", "Old timeline", "My timeline");
    await finish(call_id, { pricing: "New pricing", introduction: "Sneaky change" });
    expect((await current()).sections).toEqual({ ...text, pricing: "New pricing", timeline: "My timeline" });
  });
  it("doesn't overwrite a section the person edited while Claude was writing it", async () => {
    await draft();
    const { call_id } = await start("pricing");
    await edit("pricing", "Old pricing", "My pricing");
    expect((await finish(call_id, { pricing: "New pricing" })).code).toBe("stale");
    expect((await current()).sections.pricing).toBe("My pricing");
  });
  it("lets one of two simultaneous edits win", async () => {
    await draft();
    const results = await Promise.all([edit("pricing", "Old pricing", "A"), edit("pricing", "Old pricing", "B")]);
    expect(results.map((r) => r.ok).sort()).toEqual([false, true]);
  });
  it("brings an old version back as a new one, keeping history", async () => {
    await draft();
    await edit("pricing", "Old pricing", "Changed");
    expect(await call("sales", "restore_version", { p_proposal_id: id, p_number: 1, p_current: 2 })).toEqual({ ok: true, number: 3 });
    expect((await current()).sections).toEqual(text);
    expect((await call("sales", "restore_version", { p_proposal_id: id, p_number: 1, p_current: 2 })).code).toBe("stale");
  });
});

describe("material", () => {
  const add = (p_body: string, who = "sales") => call(who, "add_material", { p_proposal_id: id, p_name: "a.txt", p_body });
  it("adds the same text once and stops at five", async () => {
    const twice = await Promise.all([add("same"), add("same")]);
    expect(twice.map((r) => r.ok).sort()).toEqual([false, true]);
    for (const n of [2, 3, 4, 5]) await add(`text ${n}`);
    expect((await add("text 6")).code).toBe("too_many");
  });
});

describe("who can do what", () => {
  it("refuses everyone but the owner", async () => {
    await draft();
    for (const [who, code] of [["sales2", "not_found"], ["admin", "not_found"], ["approver", "not_allowed"], ["norole", "not_allowed"]]) {
      expect((await start(null, who)).code).toBe(code);
      expect((await edit("pricing", "Old pricing", "x", who)).code).toBe(code);
      expect((await call(who, "add_material", { p_proposal_id: id, p_name: "a", p_body: "b" })).code).toBe(code);
    }
  });
  it("won't let someone else report on a call", async () => {
    const { call_id } = await start();
    expect((await finish(call_id, text, {}, "sales2")).code).toBe("not_running");
  });
  it("hides drafts from other salespeople and approvers", async () => {
    await draft();
    for (const who of ["sales2", "approver", "norole"]) {
      for (const table of ["proposal_versions", "ai_calls"]) {
        const { data } = await people[who].from(table).select("*").eq("proposal_id", id);
        expect(data).toEqual([]);
      }
    }
  });
  it("refuses direct writes to every table", async () => {
    await draft();
    for (const table of ["proposal_versions", "ai_calls", "source_materials"]) {
      const { error } = await people.sales.from(table).delete().eq("proposal_id", id);
      expect(error?.code).toBe("42501");
    }
  });
  it("freezes everything once the proposal leaves drafting", async () => {
    await draft();
    const { call_id } = await start("pricing");
    sql(`update public.proposals set status = 'in_review' where id = '${id}'`);
    expect((await finish(call_id, { pricing: "Late" })).code).toBe("locked");
    expect((await edit("pricing", "Old pricing", "x")).code).toBe("locked");
    expect((await call("sales", "add_material", { p_proposal_id: id, p_name: "a", p_body: "b" })).code).toBe("locked");
  });
});

describe("reading a document into the notes", () => {
  const read = (who = "sales") => call(who, "start_ai_call", { p_proposal_id: id, p_purpose: "read", p_section: null, p_model: "claude-sonnet-5-6" });
  it("records the cost, adds no version, and needs nothing filled in first", async () => {
    const { call_id } = await read();
    expect(await finish(call_id, null)).toMatchObject({ ok: true });
    expect(await current()).toBeNull();
    expect(sql(`select status || cost_usd from public.ai_calls where id = '${call_id}'`)).toMatch(/^ok0\.007/);
  });
  it("is refused for someone else's proposal, and while another request is running", async () => {
    expect(await read("sales2")).toMatchObject({ ok: false });
    await read();
    expect(await read()).toMatchObject({ ok: false, code: "busy" });
  });
});
