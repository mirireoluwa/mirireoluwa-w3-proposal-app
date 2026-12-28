// The review between two people: a salesperson and an approver, each in their own browser.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

test.beforeAll(() => {
  execFileSync("psql", ["-q", "postgresql://postgres@127.0.0.1:54322/postgres", "-c",
    "update public.ai_calls set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day' and (status <> 'running' or started_at < now() - interval '1 minute')"]);
});

async function signIn(page: Page, who: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`${who}@test.local`);
  await page.getByLabel("Password", { exact: true }).fill(`local-only-${who}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/proposals$/);
}
async function draft(page: Page, company: string) {
  await signIn(page, "sales");
  await page.goto("/proposals/new");
  for (const [label, value] of Object.entries({
    "Client name": "Ada Obi", "Client email": `ada${Date.now()}@brightpath.example`, "Company name": company, "Date of call": "2026-12-22", "Salesperson name": "Tunde Bello",
    "Summary of client's needs": "Dispatchers copy delivery updates from WhatsApp by hand, and customers wait hours for an answer.", "Goals and objectives": "Same-day answers.",
    "Project scope": "A tracking dashboard and automatic customer updates for both depots.", "Recommended services or deliverables": "Tracking dashboard", "Proposed timeline": "6 weeks", "Estimated pricing": "₦4,500,000",
  })) await page.getByLabel(label).fill(value);
  await page.getByRole("button", { name: "Continue to the proposal" }).click();
  await page.getByRole("button", { name: "Write the draft" }).click();
  await expect(page.getByRole("button", { name: "Edit Timeline" })).toBeVisible();
}
async function submit(page: Page) {
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByRole("button", { name: "Take it back" })).toBeVisible();
}
async function approver(browser: Browser, url: string) {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, "approver");
  await page.goto(url);
  return page;
}
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const panel = (page: Page, name: string) => page.getByRole("complementary").getByRole("region", { name });
const alert = (page: Page) => page.locator("main").getByRole("alert").filter({ hasText: /\w/ });

test("a colleague asks for changes, then approves the new version", async ({ page, browser }) => {
  await draft(page, "Review Co");
  await submit(page);
  await expect(button(page, "Edit Timeline")).toHaveCount(0);
  const boss = await approver(browser, page.url());
  await expect(boss.getByRole("heading", { name: "Read it, then decide" })).toBeVisible();
  await expect(button(boss, "Edit Timeline")).toHaveCount(0);

  await button(boss, "Add a note on Timeline").click();
  await boss.getByLabel("What should change here?").fill("Say when the 6 weeks start.");
  await expect(button(boss, "Approve")).toHaveCount(0);      // notes would be lost
  await button(boss, "Ask for changes").click();
  await boss.getByLabel(/What should change overall/).fill("Nearly there.");
  await button(boss, "Request changes").click();
  await expect(boss.getByText("Changes requested", { exact: true }).first()).toBeVisible();

  await page.reload();
  await expect(panel(page, "Changes requested")).toContainText("Nearly there.");
  await expect(page.getByRole("region", { name: "Timeline", exact: true })).toContainText("approver@test.local asked: Say when the 6 weeks start.");
  await button(page, "Edit Timeline").click();
  await page.getByRole("textbox", { name: "Timeline" }).fill("The work takes 6 weeks from the day you sign.");
  await button(page, "Save").click();
  await submit(page);

  await boss.reload();
  await expect(panel(boss, "Waiting for you")).toContainText("Changed since then: Timeline.");
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toContainText("Approved by you");
  await page.reload();
  await expect(panel(page, "Approved")).toContainText("Approved by approver@test.local");
});

test("changing an approved proposal cancels the approval, after asking once", async ({ page, browser }) => {
  await draft(page, "Reopen Co");
  await submit(page);
  const boss = await approver(browser, page.url());
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toBeVisible();
  await page.reload();
  await button(page, "Change it").click();
  await button(page, "Keep it").click();
  await button(page, "Change it").click();
  await button(page, "Reopen it").click();
  await expect(button(page, "Submit for review")).toBeVisible();
  await boss.reload();
  await expect(boss.getByText("We can't find that page")).toBeVisible();
});

test("an approver can't approve text that changed while they were reading", async ({ page, browser }) => {
  await draft(page, "Swap Co");
  await submit(page);
  const boss = await approver(browser, page.url());
  await expect(button(boss, "Approve")).toBeVisible();
  await button(page, "Take it back").click();
  await button(page, "Edit Introduction").click();
  await page.getByRole("textbox", { name: "Introduction" }).fill("Different words.");
  await button(page, "Save").click();
  await submit(page);
  await button(boss, "Approve").click();
  await expect(alert(boss)).toContainText("changed since you opened it");
  await boss.reload();
  await expect(boss.getByText("Different words.")).toBeVisible();
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toBeVisible();
});

test("a proposal with an invented figure can't be submitted", async ({ page }) => {
  await draft(page, "Invents Review");
  await expect(page.getByRole("heading", { name: "3 to fix before review" })).toBeVisible();
  await expect(button(page, "Submit for review")).toHaveCount(0);
});

test("a salesperson sees a clear message when a colleague decided first", async ({ page, browser }) => {
  await draft(page, "Race Co");
  await submit(page);
  const boss = await approver(browser, page.url());
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toBeVisible();
  await button(page, "Take it back").click();
  await expect(alert(page)).toContainText("A colleague has just decided");
});
