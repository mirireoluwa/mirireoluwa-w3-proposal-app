// Runs against the local copy of Supabase: npm run stack, then npm run test:db
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { emptyIntake } from "@/lib/intake";

const URL = "http://127.0.0.1:54321";
const people: Record<string, SupabaseClient> = {};
const open = () => createClient(URL, "sb_publishable_local", { auth: { persistSession: false } });
const save = (who: string, args: Record<string, unknown>) =>
  people[who].rpc("save_intake", { p_client_key: randomUUID(), p_fields: { ...emptyIntake(), client_name: "Ada" }, ...args });

beforeAll(async () => {
  people.anon = open();
  for (const who of ["sales", "sales2", "approver", "admin", "norole"]) {
    people[who] = open();
    const { error } = await people[who].auth.signInWithPassword({ email: `${who}@test.local`, password: `local-only-${who}` });
    if (error) throw error;
  }
});

describe("saving", () => {
  it("creates once even when the same create arrives five times at once", async () => {
    const p_client_key = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => save("sales", { p_client_key })));
    expect(new Set(results.map((r) => r.data.id)).size).toBe(1);
    const { data } = await people.sales.from("proposals").select("id").eq("client_key", p_client_key);
    expect(data).toHaveLength(1);
  });

  it("refuses a late create that would wipe newer text", async () => {
    const p_client_key = randomUUID();
    await save("sales", { p_client_key });
    const { data } = await save("sales", { p_client_key, p_fields: { ...emptyIntake(), client_name: "Old blank form" } });
    expect(data.code).toBe("stale");
  });

  it("lets only one of two simultaneous edits win", async () => {
    const { data: made } = await save("sales", {});
    const edit = (client_name: string) => save("sales", {
      p_proposal_id: made.id, p_expected_version: made.lock_version, p_fields: { ...emptyIntake(), client_name },
    });
    const results = await Promise.all([edit("First"), edit("Second")]);
    expect(results.map((r) => r.data.ok).sort()).toEqual([false, true]);
    expect(results.find((r) => !r.data.ok)!.data.code).toBe("stale");
  });

  it("does not raise the version when nothing changed", async () => {
    const { data: made } = await save("sales", {});
    const { data } = await save("sales", { p_proposal_id: made.id, p_expected_version: made.lock_version });
    expect(data).toEqual(made);
  });

  it("refuses 30 February", async () => {
    const { data } = await save("sales", { p_fields: { ...emptyIntake(), date_of_call: "2026-02-30" } });
    expect(data.code).toBe("bad_date");
  });

  it("refuses text over the limit even if the page's limit is bypassed", async () => {
    const { error } = await save("sales", { p_fields: { ...emptyIntake(), client_name: "x".repeat(121) } });
    expect(error?.code).toBe("23514");
  });
});

describe("who can do what", () => {
  it("refuses to save for approvers and people without a role", async () => {
    for (const who of ["approver", "norole"]) expect((await save(who, {})).data.code).toBe("not_allowed");
  });
  it("refuses signed-out callers outright", async () => {
    expect((await save("anon", {})).error?.code).toBe("42501");
    expect((await people.anon.from("proposals").select("id")).error?.code).toBe("42501");
  });
  it("hides a proposal from another salesperson, and from the approver while it is a draft", async () => {
    const { data: made } = await save("sales", {});
    const see = async (who: string) => (await people[who].from("proposals").select("id").eq("id", made.id)).data?.length;
    expect(await Promise.all(["sales", "sales2", "approver", "norole", "admin"].map(see))).toEqual([1, 0, 0, 0, 1]);
    const { data } = await save("sales2", { p_proposal_id: made.id, p_expected_version: made.lock_version });
    expect(data.code).toBe("not_found");
  });
  it("refuses direct table writes, such as setting a proposal to approved", async () => {
    const { data: made } = await save("sales", {});
    for (const who of ["sales", "admin"]) {
      expect((await people[who].from("proposals").update({ status: "approved" }).eq("id", made.id)).error?.code).toBe("42501");
      expect((await people[who].from("proposals").delete().eq("id", made.id)).error?.code).toBe("42501");
    }
  });
  it("shows the event message but never the technical detail", async () => {
    const { data: made } = await save("sales", {});
    expect((await people.sales.from("events").select("message").eq("proposal_id", made.id)).data).toEqual([{ message: "Proposal started" }]);
    expect((await people.sales.from("events").select("detail")).error?.code).toBe("42501");
    expect((await people.sales2.from("events").select("id").eq("proposal_id", made.id)).data).toEqual([]);
  });
});
