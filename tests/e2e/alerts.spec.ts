// The email an admin gets when something breaks, sent to the stand-in mail server.
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const sql = (q: string) => execFileSync("psql", ["-qtA", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
const plain = (raw: string) => raw.replace(/=\r\n/g, "").replace(/=3D/g, "=");

test("a failed Claude request reaches the admin by email, without the client's name", async ({ page }) => {
  // Forget earlier alerts, so this failure isn't held back as a repeat.
  sql("update public.alerts set claimed_at = claimed_at - interval '2 days' where state <> 'repeat'");
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("sales@test.local");
  await page.getByLabel("Password", { exact: true }).fill("local-only-sales");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/proposals$/);
  await page.goto("/proposals/new");
  const company = `Badkey ${Date.now()}`;
  for (const [label, value] of Object.entries({
    "Client name": "Ada Obi", "Client email": "ada@client.example", "Company name": company, "Date of call": "2026-12-22", "Salesperson name": "Tunde Bello",
    "Summary of client's needs": "Dispatchers copy delivery updates by hand, and customers wait hours for an answer.", "Goals and objectives": "Same-day answers.",
    "Project scope": "A tracking dashboard for both depots.", "Recommended services or deliverables": "Dashboard", "Proposed timeline": "6 weeks", "Estimated pricing": "₦4,500,000",
  })) await page.getByLabel(label).fill(value);
  await page.getByRole("button", { name: "Continue to the proposal" }).click();
  await page.getByRole("button", { name: "Write the draft" }).click();
  await expect(page.locator("main").getByRole("alert").filter({ hasText: "API key was rejected" })).toBeVisible();

  const id = page.url().match(/proposals\/([0-9a-f-]+)/)![1];
  const event = () => sql(`select e.id || ':' || coalesce(a.state, 'waiting') from public.events e left join public.alerts a on a.event_id = e.id where e.proposal_id = '${id}' and e.severity = 'error'`);
  await expect.poll(event, { timeout: 15_000 }).toMatch(/:(sent|repeat)$/);
  const mails = readFileSync("/tmp/w3-mail.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l) as { to: string; raw: string }).filter((m) => m.to === "admin@koya.example");
  expect(mails.some((m) => plain(m.raw).includes("The Claude API key was rejected") && plain(m.raw).includes("/proposals/activity?show=problems"))).toBe(true);
  expect(mails.some((m) => m.raw.includes(company))).toBe(false);
});
