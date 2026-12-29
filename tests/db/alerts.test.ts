// Which problems an admin is emailed about, and how often. Runs against the local copy of Supabase.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { beforeAll, beforeEach, expect, it } from "vitest";

const people: Record<string, SupabaseClient> = {};
const sql = (q: string) => execFileSync("psql", ["-qtA", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
const call = async (who: string, name: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await people[who].rpc(name, args);
  if (error) throw error;
  return data;
};
type Claimed = { id: number; step: string; message: string }[];
const claim = async (who = "sales"): Promise<Claimed> => call(who, "claim_alerts");
const finish = (ids: number[], sent: boolean) => call("sales", "finish_alerts", { p_ids: ids, p_sent: sent, p_reason: "Because." });
const event = (message: string, severity = "error", step = "drafting") =>
  sql(`insert into public.events (severity, step, message, detail) values ('${severity}', '${step}', '${message.replaceAll("'", "''")}', 'secret detail')`);
const later = (minutes: number) => sql(`update public.alerts set claimed_at = claimed_at - interval '${minutes} minutes'`);

beforeAll(async () => {
  const connect = () => createClient("http://127.0.0.1:54321", "sb_publishable_local", { auth: { persistSession: false } });
  people.visitor = connect();
  for (const who of ["sales", "sales2", "admin", "norole"]) {
    people[who] = connect();
    const { error } = await people[who].auth.signInWithPassword({ email: `${who}@test.local`, password: `local-only-${who}` });
    if (error) throw error;
  }
});
// Start each test with every earlier problem already dealt with, and long ago.
beforeEach(() => {
  sql("insert into public.alerts (event_id, state) select id, 'repeat' from public.events on conflict do nothing");
  sql("update public.alerts set state = 'repeat', claimed_at = now() - interval '3 days'");
  sql("update public.events set created_at = created_at - interval '3 days' where severity <> 'info'");
});

it("tells about errors and unclear sends only, without the technical detail", async () => {
  event("Claude is busy"); event("Not sure the email was sent", "warning", "delivery"); event("An earlier request never finished", "warning");
  event("Proposal started", "info"); event("Add what's missing in the notes first: a name"); event("No email", "error", "alerts");
  const got = await claim();
  expect(got.map((p) => p.message)).toEqual(["Claude is busy", "Not sure the email was sent"]);
  expect(JSON.stringify(got)).not.toContain("secret");
  await finish(got.map((p) => p.id), true);
  later(20);
  expect(await claim()).toEqual([]);
});

it("gives each problem to one server only, however many ask at once", async () => {
  event("Claude is busy");
  const all = await Promise.all([claim(), claim("sales2"), claim("admin"), claim(), claim()]);
  expect(all.flat()).toHaveLength(1);
});

it("emails the same problem once an hour", async () => {
  event("Claude is busy"); event("Claude is busy");
  const first = await claim();
  expect(first).toHaveLength(1);
  await finish([first[0].id], true);
  event("Claude is busy"); event("The mail server is down", "error", "delivery");
  const second = await claim();
  expect(second.map((p) => p.message)).toEqual(["The mail server is down"]);
  await finish([second[0].id], true);
  later(61);
  event("Claude is busy");
  expect(await claim()).toHaveLength(1);
});

it("tries again when an alert didn't leave, three times in all, and says so in Activity once", async () => {
  event("Claude is busy");
  for (let i = 1; i <= 3; i++) {
    const got = await claim();
    expect(got).toHaveLength(1);
    if (i !== 2) await finish([got[0].id], false);      // the second time, the server stopped and never answered
    expect(await claim()).toEqual([]);
    later(11);
  }
  expect(await claim()).toEqual([]);
  expect(sql("select count(*) from public.events where step = 'alerts' and message like 'An alert email couldn%Because.' and created_at > now() - interval '1 minute'")).toBe("1");
});

it("stops at 20 alert emails a day", async () => {
  for (let i = 0; i < 20; i++) { event(`Problem ${i}`); expect(await claim()).toHaveLength(1); }
  event("One more");
  expect(await claim()).toEqual([]);
});

it("keeps outsiders out, and reports only on proposals the person can see", async () => {
  event("Claude is busy");
  await expect(claim("visitor")).rejects.toBeTruthy();
  expect(await claim("norole")).toEqual([]);
  for (const who of ["sales", "admin"]) expect((await people[who].from("alerts").select("*")).error).toBeTruthy();
  const { id } = await call("sales", "save_intake", { p_client_key: crypto.randomUUID(), p_fields: { company_name: "Mine" } });
  const report = (who: string, step = "intake") => call(who, "report_problem", { p_proposal_id: id, p_step: step, p_message: `From ${who}`, p_detail: "x" });
  await report("sales"); await report("sales2"); await report("norole");
  expect(sql("select message || ':' || coalesce(proposal_id::text, 'none') from public.events where message like 'From %' and created_at > now() - interval '1 minute' order by id")).toBe(`From sales:${id}\nFrom sales2:none`);
  await expect(report("sales", "alerts")).rejects.toBeTruthy();
});

it("lets one person report 30 problems an hour", async () => {
  for (let i = 0; i < 32; i++) await call("sales2", "report_problem", { p_proposal_id: null, p_step: "intake", p_message: `Many ${i}` });
  expect(sql("select count(*) from public.events where message like 'Many %' and created_at > now() - interval '1 minute'")).toBe("30");
});
