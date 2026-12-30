import { describe, expect, it } from "vitest";
import { amounts, checkIntake, durations, isRealDate, todayInLagos, type Intake } from "@/lib/intake";

const TODAY = "2026-12-28";
const good: Intake = {
  client_name: "Ada Obi", client_email: "ada@brightpath.example", company_name: "BrightPath Logistics",
  date_of_call: "2026-12-22", salesperson_name: "Tunde Bello",
  client_needs_summary: "Dispatchers copy delivery updates from WhatsApp into a spreadsheet by hand, and customers wait hours for answers.",
  project_scope: "A tracking dashboard and automatic customer updates for the Lagos and Ibadan depots.",
  goals_and_objectives: "Cut manual updates and answer customers the same day.",
  recommended_services: "Dashboard, WhatsApp updates, staff training.",
  proposed_timeline: "6 weeks in two phases", estimated_pricing: "₦4,500,000",
};
const run = (change: Partial<Intake> = {}) => checkIntake({ ...good, ...change }, TODAY);
const fields = (list: { field: string }[]) => list.map((f) => f.field);

describe("complete intake", () => {
  it("has nothing to fix", () => expect(run()).toEqual({ blockers: [], gaps: [], checks: [] }));
});

describe("blockers", () => {
  it("names every missing must-have", () => {
    const empty = Object.fromEntries(Object.keys(good).map((k) => [k, "  "])) as Intake;
    expect(fields(checkIntake(empty, TODAY).blockers)).toEqual([
      "client_name", "client_email", "company_name", "date_of_call", "salesperson_name", "client_needs_summary", "project_scope",
    ]);
  });
  it.each(["ada", "ada@", "ada@site", "ada@a.com, bo@b.com", "a..b@c.com", "Ada <ada@c.com>"])("refuses email %s", (client_email) =>
    expect(fields(run({ client_email }).blockers)).toEqual(["client_email"]));
  it("refuses 30 February", () => expect(run({ date_of_call: "2026-02-30" }).blockers[0].message).toMatch(/doesn't exist/));
  it("refuses tomorrow and accepts today", () => {
    expect(fields(run({ date_of_call: "2026-12-29" }).blockers)).toEqual(["date_of_call"]);
    expect(run({ date_of_call: TODAY }).blockers).toEqual([]);
  });
  it("treats TBD as missing", () => expect(fields(run({ project_scope: "TBD" }).blockers)).toEqual(["project_scope"]));
});

describe("gaps", () => {
  it.each(["", "TBD", "to be confirmed", "₦2m, rest TBC", "ask finance", "4,500,000"])("pricing %j is a gap", (estimated_pricing) =>
    expect(fields(run({ estimated_pricing }).gaps)).toEqual(["estimated_pricing"]));
  it.each(["₦4,500,000", "N4.5m", "$3k to $5k", "NGN 900,000", "2 million naira"])("pricing %j is fine", (estimated_pricing) =>
    expect(run({ estimated_pricing }).gaps).toEqual([]));
  it("flags a missing timeline", () => expect(fields(run({ proposed_timeline: "" }).gaps)).toEqual(["proposed_timeline"]));
});

describe("worth checking", () => {
  it("asks questions when notes are thin", () =>
    expect(fields(run({ client_needs_summary: "Needs a website" }).checks)).toEqual(["client_needs_summary"]));
  it("spots durations that disagree", () =>
    expect(fields(run({ project_scope: good.project_scope + " Done in 3 months." }).checks)).toEqual(["proposed_timeline"]));
  it("accepts the same duration written differently", () =>
    expect(run({ project_scope: good.project_scope + " A six-week project." }).checks).toEqual([]));
  it("spots prices that disagree", () =>
    expect(fields(run({ recommended_services: "Dashboard for ₦3m" }).checks)).toEqual(["estimated_pricing"]));
  it("points out commas in the wrong place", () => {
    expect(run({ estimated_pricing: "₦67,50,000" }).checks.map((c) => c.message)).toEqual([expect.stringContaining("67,50,000")]);
    expect(run({ estimated_pricing: "₦6,750,000 to ₦12,000,000, or 3, 4 payments" }).checks).toEqual([]);
  });
  it("suggests a fix for a mistyped domain", () =>
    expect(run({ client_email: "ada@gmial.com" }).checks[0].message).toContain("gmail.com"));
});

describe("helpers", () => {
  it("reads amounts", () => expect(amounts("₦4,500,000 or $3k, then 2 million naira")).toEqual([4_500_000, 3_000, 2_000_000]));
  it("does not read ordinary words as money", () => expect(amounts("Plan 3 depots, 40 drivers, N/A")).toEqual([]));
  it("reads durations", () => expect(durations("six-week pilot, then 2 months")).toEqual([42, 60]));
  it("knows leap years", () => { expect(isRealDate("2028-02-29")).toBe(true); expect(isRealDate("2026-02-29")).toBe(false); });
  it("uses the Lagos date just after midnight there", () => expect(todayInLagos(new Date("2026-12-28T23:30:00Z"))).toBe("2026-12-29"));
});
