// What a team does around a proposal: sorting the list, handing over, the client's answer, deleting.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

const sql = (q: string) => execFileSync("psql", ["-qtA", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", q]).toString().trim();
// Before every test: all tests share one account, and its limit of 30 Claude requests a day.
test.beforeEach(() => {
  sql("update public.ai_calls set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day' and (status <> 'running' or started_at < now() - interval '1 minute')");
  sql("update public.deliveries set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day'");
});

async function signIn(page: Page, who: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`${who}@test.local`);
  await page.getByLabel("Password", { exact: true }).fill(`local-only-${who}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/proposals$/);
}
async function draft(page: Page, company: string, email: string) {
  await signIn(page, "sales");
  await page.goto("/proposals/new");
  for (const [label, value] of Object.entries({
    "Client name": "Ada Obi", "Client email": email, "Company name": company, "Date of call": "2026-12-22", "Salesperson name": "Tunde Bello",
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

const bar = (page: Page, name: string | RegExp) => page.getByRole("heading", { name, level: 2 });
async function approved(page: Page, browser: Browser, company: string, email = "ada@client.example") {
  await draft(page, company, email);
  await submit(page);
  const boss = await approver(browser, page.url());
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toContainText("By you");
  await page.reload();
  return boss;
}
async function send(page: Page) {
  await page.getByRole("button", { name: /^(Send to client|Try again)$/ }).click();
  await button(page, "Send email").click();
}

const modal = (page: Page) => page.getByRole("dialog", { name: /^(Hand to a colleague|Delete this proposal\?)$/ });

test("the list sorts by every column, and keeps the order while searching and paging", async ({ page }) => {
  await signIn(page, "admin");
  const sort = page.getByRole("navigation", { name: "Sort the list" });
  const amounts = async () => (await page.locator(".proposals .row-price").allTextContents());
  await expect(sort.getByRole("link", { name: /^Last change, sorted newest first/ })).toBeVisible();

  await sort.getByRole("link", { name: /^Client/ }).click();
  await expect(sort.getByRole("link", { name: /^Client, sorted A to Z/ })).toBeVisible();
  const names = async () => (await page.locator(".proposals strong").allTextContents()).map((n) => n.toLowerCase());
  const up = await names();
  expect(up).toEqual([...up].sort((a, b) => a.localeCompare(b, "en")));
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL(/sort=client.*page=2/);
  await expect(sort.getByRole("link", { name: /sorted A to Z/ })).toBeVisible();

  await sort.getByRole("link", { name: /^Client/ }).click();
  await expect(sort.getByRole("link", { name: /sorted Z to A/ })).toBeVisible();
  await expect(page).not.toHaveURL(/page=/);                       // a new order starts at the top
  expect((await names())[0] >= up[0]).toBe(true);

  await sort.getByRole("link", { name: /^Price/ }).click();
  await expect(sort.getByRole("link", { name: /sorted highest first/ })).toBeVisible();
  const naira = (await amounts()).filter((a) => /^₦[\d,]+$/.test(a)).map((a) => Number(a.replace(/\D/g, "")));
  expect(naira).toEqual([...naira].sort((a, b) => b - a));
  await page.getByLabel("Search by company or client").fill("a");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/q=a/);
  await expect(page).toHaveURL(/sort=price/);
  await page.goto("/proposals?sort=drop%20table&dir=sideways");      // nonsense in the address falls back
  await expect(sort.getByRole("link", { name: /^Last change, sorted newest first/ })).toBeVisible();
});

test("a proposal is handed to a colleague, who is told and can carry on", async ({ page, browser }) => {
  const company = `Handover ${Date.now()}`;
  await draft(page, company, `h${Date.now()}@client.example`);
  await button(page, "Hand to a colleague").click();
  await expect(button(page, "Hand over")).toBeDisabled();
  await page.getByLabel("Who takes over?").selectOption("sales2@test.local");
  await expect(modal(page)).toContainText("The client still sees Tunde Bello's name");
  const url = page.url();
  await button(page, "Hand over").click();
  await expect(page).toHaveURL(/\/proposals$/);
  await expect(page.getByText(company)).toHaveCount(0);

  const other = await (await browser.newContext()).newPage();
  await signIn(other, "sales2");
  await other.getByRole("button", { name: /^Notifications/ }).click();
  await expect(other.getByRole("dialog", { name: "Notifications" }).getByRole("link", { name: new RegExp(`${company}.*Handed to you`) })).toBeVisible();
  await other.goto(url);
  await expect(button(other, "Edit Timeline")).toBeVisible();
});

test("a colleague with the same client is named, on the notes and on the proposal", async ({ page, browser }) => {
  const company = `Shared ${Date.now()}`;
  const other = await (await browser.newContext()).newPage();
  await signIn(other, "sales2");
  await other.goto("/proposals/new");
  await other.getByLabel("Company name").fill(`${company} Ltd`);
  await other.getByLabel("Client name").fill("Someone");
  await expect(other.getByText("Saved", { exact: false }).first()).toBeVisible();
  await expect.poll(() => sql(`select count(*) from public.proposals where company_name = '${company} Ltd'`)).toBe("1");

  await draft(page, company, `s${Date.now()}@client.example`);
  await expect(page.getByText("sales2@test.local already has a proposal for this client.")).toBeVisible();
  await page.getByRole("link", { name: "Notes" }).click();
  await expect(page.getByText("sales2@test.local already has a proposal for this client.")).toBeVisible();
});

test("the client's answer is recorded, shown in the list, and can be undone", async ({ page, browser }) => {
  const company = `Answer ${Date.now()}`;
  const boss = await approved(page, browser, company);
  await send(page);
  await expect(bar(page, "Sent")).toBeVisible();
  await expect(button(page, "Delete")).toHaveCount(0);     // a client has it
  await button(page, "Client said no").click();
  await page.getByLabel("Why? (optional)").fill("Budget moved to next year.");
  await button(page, "Save").click();
  await expect(bar(page, "Client said no")).toBeVisible();
  await expect(page.getByText("Budget moved to next year.")).toBeVisible();
  await button(page, "Undo answer").click();
  await button(page, "Client said yes").click();
  await expect(bar(page, "Client said yes")).toBeVisible();
  await boss.goto(`/proposals?q=${encodeURIComponent(company)}`);
  await expect(boss.getByRole("listitem").filter({ hasText: company })).toContainText("Accepted");
  await boss.getByRole("link", { name: new RegExp(company) }).click();
  await expect(bar(boss, "Client said yes")).toBeVisible();
  await expect(button(boss, "Undo answer")).toHaveCount(0);
});

test("a draft is deleted only after a second click, and is gone for good", async ({ page }) => {
  const company = `Delete ${Date.now()}`;
  await draft(page, company, `d${Date.now()}@client.example`);
  const url = page.url();
  await button(page, "Delete").click();
  await expect(button(page, "Keep it")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await expect(button(page, "Delete")).toBeFocused();
  await button(page, "Delete").click();
  await button(page, "Keep it").click();
  await expect(modal(page)).toHaveCount(0);
  await button(page, "Delete").click();
  await button(page, "Delete for good").click();
  await expect(page).toHaveURL(/\/proposals$/);
  await expect(page.getByText(company)).toHaveCount(0);
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
  expect(sql(`select count(*) from public.proposals where company_name = '${company}'`)).toBe("0");
});

test("a review that waits more than a day reminds the approver", async ({ page, browser }) => {
  test.skip(["6", "7"].includes(sql("select extract(isodow from now() at time zone 'Africa/Lagos')")), "no reminders at the weekend");
  const company = `Waiting ${Date.now()}`;
  await draft(page, company, `w${Date.now()}@client.example`);
  await submit(page);
  sql(`update public.reviews set created_at = created_at - interval '25 hours' where proposal_id = (select id from public.proposals where company_name = '${company}')`);
  const boss = await (await browser.newContext()).newPage();
  await signIn(boss, "approver");
  await expect.poll(() => sql(`select count(*) from public.notifications n join public.proposals p on p.id = n.proposal_id where p.company_name = '${company}' and n.kind = 'reminder'`)).not.toBe("0");
  await boss.reload();
  await boss.getByRole("button", { name: /^Notifications/ }).click();
  await expect(boss.getByRole("dialog", { name: "Notifications" }).getByRole("link", { name: new RegExp(`${company}.*Still waiting`) })).toBeVisible();
});
