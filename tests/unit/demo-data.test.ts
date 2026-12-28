// Each sample proposal must show what it claims to, judged by the app's own review.
import { expect, it, vi } from "vitest";
import { CASES, SALESPERSON } from "@/dev/demo-data/cases";
import { checkIntake, type Intake } from "@/lib/intake";
import { pdfProblem } from "@/lib/pdf/render";
import { NEXT_STEPS, reviewProposal } from "@/lib/proposal";
vi.mock("server-only", () => ({}));

it.each(CASES.map((c) => [c.company, c] as const))("%s", (_, c) => {
  const intake: Intake = { client_name: c.client, client_email: c.email, company_name: c.company, date_of_call: c.call, salesperson_name: SALESPERSON, client_needs_summary: c.needs,
    goals_and_objectives: c.goals, project_scope: c.scope, recommended_services: c.services, proposed_timeline: c.timeline, estimated_pricing: c.price };
  if (!c.text) return expect(checkIntake(intake, "2026-12-28").blockers.length > 0).toBe(c.company === "Sahel Textiles");
  const materials = (c.material ?? []).map((m, i) => ({ id: String(i), ...m }));
  let sections = { ...c.text, next_steps: NEXT_STEPS };
  for (const e of c.edits ?? []) sections = { ...sections, [e.section]: e.text };
  const { mustFix, lookAt } = reviewProposal({ sections, facts: c.facts ?? [], intake, materials, basedOn: { ...intake, ...c.notesBefore, material_ids: materials.map((m) => m.id) } });
  const missing = (want: string[], got: { message: string }[]) => ({ got: got.map((g) => g.message), missed: want.filter((w) => !got.some((g) => g.message.includes(w))) });
  expect(missing(c.fix, mustFix)).toEqual({ got: expect.objectContaining({ length: c.fix.length }), missed: [] });
  expect(missing(c.look ?? [], lookAt)).toEqual({ got: expect.objectContaining({ length: (c.look ?? []).length }), missed: [] });
  expect(pdfProblem({ client_name: c.client, company_name: c.company, salesperson_name: SALESPERSON, date_of_call: c.call, sections })).toBeNull();
});
