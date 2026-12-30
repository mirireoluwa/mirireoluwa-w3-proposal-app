// The brief's failure scenario: making the PDF, approving, sending and writing the record each fail once, on purpose.
// The database refuses one named proposal by a trigger, so tests running alongside are not touched.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const sql = (q: string) => execFileSync("psql", ["-qtA", "-v", "ON_ERROR_STOP=1", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
const mails = (to: string) => readFileSync("/tmp/w3-mail.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l) as { to: string; raw: string }).filter((m) => m.to === to).map((m) => m.raw.replace(/=\r\n/g, ""));
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const idOf = (page: Page) => page.url().match(/proposals\/([0-9a-f-]{36})/)![1];
const events = (id: string) => sql(`select severity || ' ' || message from public.events where proposal_id = '${id}' order by id`);

test.beforeEach(() => {
  sql("update public.ai_calls set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day' and (status <> 'running' or started_at < now() - interval '1 minute')");
  sql("update public.deliveries set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day'");
  // One person can log 30 problems an hour. Earlier test runs use that up.
  sql("update public.events set created_at = created_at - interval '2 hours' where severity = 'error' and created_at between now() - interval '1 hour' and now() - interval '2 minutes'");
});

/** Makes the database refuse one kind of write for one proposal, until the returned function is called. */
function refuse(table: "proposals" | "deliveries" | "events", when: "insert" | "update", id: string) {
  const name = `test_refuse_${id.replaceAll("-", "")}`;
  const key = table === "proposals" ? "id" : "proposal_id";
  sql(`create function app.${name}() returns trigger language plpgsql as $$ begin raise exception 'forced failure on ${table}'; end $$;
    create trigger ${name} before ${when} on public.${table} for each row when (new.${key} = '${id}') execute function app.${name}()`);
  return () => sql(`drop function if exists app.${name}() cascade`);
}

async function signIn(page: Page, who: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`${who}@test.local`);
  await page.getByLabel("Password", { exact: true }).fill(`local-only-${who}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/proposals$/);
}
async function submitted(page: Page, browser: Browser, company: string) {
  await signIn(page, "sales");
  await page.goto("/proposals/new");
  for (const [label, value] of Object.entries({
    "Client name": "Ada Obi", "Client email": "ada@client.example", "Company name": company, "Date of call": "2026-12-22", "Salesperson name": "Tunde Bello",
    "Summary of client's needs": "Dispatchers copy delivery updates from WhatsApp by hand, and customers wait hours for an answer.", "Goals and objectives": "Same-day answers.",
    "Project scope": "A tracking dashboard and automatic customer updates for both depots.", "Recommended services or deliverables": "Tracking dashboard", "Proposed timeline": "6 weeks", "Estimated pricing": "₦4,500,000",
  })) await page.getByLabel(label).fill(value);
  await button(page, "Continue to the proposal").click();
  await button(page, "Write the draft").click();
  await button(page, "Submit for review").click();
  await expect(button(page, "Take it back")).toBeVisible();
  const boss = await (await browser.newContext()).newPage();
  await signIn(boss, "approver");
  await boss.goto(page.url());
  return boss;
}
async function approved(page: Page, browser: Browser, company: string) {
  const boss = await submitted(page, browser, company);
  await button(boss, "Approve").click();
  await expect(boss.getByRole("complementary").getByRole("region", { name: "Approved" })).toBeVisible();
  await page.reload();
}

for (const [what, table, when] of [["the approval can't be saved", "proposals", "update"], ["the activity log can't be written", "events", "insert"]] as const) {
  test(`${what}: the approver is told, nothing is half approved, and it works once repaired`, async ({ page, browser }) => {
    const boss = await submitted(page, browser, `Stuck ${table} ${Date.now()}`);
    const id = idOf(page);
    const repair = refuse(table, when, id);
    try {
      await button(boss, "Approve").click();
      await expect(boss.getByText("That wasn't saved. Try again.")).toBeInViewport({ ratio: 1 });
      expect(sql(`select status || ':' || coalesce(approved_fingerprint, 'none') from public.proposals where id = '${id}'`)).toBe("in_review:none");
      // The database log is the normal way to the admin. Without it, the email goes out directly.
      if (table === "proposals") await expect.poll(() => events(id)).toContain("error A change to a proposal couldn't be saved.");
      else await expect.poll(() => mails("admin@koya.example").some((m) => m.includes("This one is not in Activity"))).toBe(true);
    } finally { repair(); }
    await button(boss, "Approve").click();
    await expect(boss.getByRole("complementary").getByRole("region", { name: "Approved" })).toBeVisible();
  });
}

test("the send can't be recorded: the person is warned, and the client is never emailed twice", async ({ page, browser }) => {
  const company = `Unrecorded ${Date.now()}`;
  await approved(page, browser, company);
  const id = idOf(page);
  const repair = refuse("deliveries", "update", id);
  try {
    await button(page, "Send to client").click();
    await button(page, "Send email").click();
    await expect(page.getByText(/The email may have gone out, but the app couldn't record it/)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading", { name: "Not confirmed yet" })).toBeVisible();
    if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/send-unrecorded.png` }); }
    await expect.poll(() => events(id)).toContain("error An email may have gone out, but the app couldn't record it.");
  } finally { repair(); }
  sql(`update public.deliveries set started_at = started_at - interval '3 minutes' where proposal_id = '${id}'`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Did the email go out?" }).first()).toBeVisible({ timeout: 15_000 });
  expect(mails("ada@client.example").filter((m) => m.includes(company))).toHaveLength(1);
});

test("the PDF can't be made: nothing goes to a client, and a client's own failure reaches Activity", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const company = `No PDF ${Date.now()}`;
  await approved(page, browser, company);
  const id = idOf(page);
  // A second copy of the app, started from a folder where the PDF's fonts are missing.
  const folder = mkdtempSync(join(tmpdir(), "w3-no-fonts-"));
  for (const name of [".next", "node_modules", "package.json", "next.config.ts", ".env.local"]) symlinkSync(join(process.cwd(), name), join(folder, name));
  const app = "http://localhost:3101";
  const broken: ChildProcess = spawn("node", ["node_modules/next/dist/bin/next", "start", "-p", "3101"], { cwd: folder, stdio: "ignore", env: { ...process.env,
    MAIL_HOST: "127.0.0.1", MAIL_PORT: "54340", GMAIL_ADDRESS: "proposals@koya.example", GMAIL_APP_PASSWORD: "fake fake", MAIL_ALLOWED: "ada@client.example", ALERT_EMAIL: "admin@koya.example",
    ANTHROPIC_BASE_URL: "http://127.0.0.1:54330", ANTHROPIC_API_KEY: "local-fake-not-a-key" } });
  try {
    await expect.poll(() => fetch(`${app}/api/health`).then((r) => r.status, () => 0), { timeout: 30_000 }).toBe(200);
    await page.goto(`${app}/proposals/${id}/proposal`);                    // the same sign-in works on both ports
    await button(page, "Send to client").click();
    await button(page, "Send email").click();
    await expect(page.getByText("The PDF couldn't be made, so nothing went to the client. Try again.")).toBeInViewport({ ratio: 1 });
    await expect.poll(() => events(id)).toContain("error The PDF of an approved proposal couldn't be made.");
    expect(mails("ada@client.example").filter((m) => m.includes(company))).toHaveLength(0);
    if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/pdf-refused.png` }); }

    // A client whose link was made while all was well.
    const token = sql(`insert into public.shares (proposal_id, version_number, fingerprint, created_by) select id, approved_version, approved_fingerprint, owner_id from public.proposals where id = '${id}' returning token`);
    for (let i = 0; i < 2; i++) {
      const answer = await fetch(`${app}/p/${token}/pdf`);
      expect(answer.status).toBe(500);
      expect(await answer.text()).toContain("read the proposal on the page");
    }
    await expect.poll(() => events(id).split("\n").filter((e) => e === "error A client couldn't download the PDF of their proposal.")).toHaveLength(1);
  } finally { broken.kill(); }
});
