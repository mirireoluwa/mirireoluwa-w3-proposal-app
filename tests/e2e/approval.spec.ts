// The review between two people: a salesperson and an approver, each in their own browser.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

// Before every test: all tests share one account, and its limit of 30 Claude requests a day.
test.beforeEach(() => {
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
  await expect(panel(boss, "Approved")).toContainText("By you");
  await page.reload();
  await expect(panel(page, "Approved")).toContainText("By approver@test.local");

  // Activity names whoever decided, and tells each person which steps were their own.
  const id = page.url().match(/proposals\/([0-9a-f-]{36})/)![1];
  await page.goto(`/proposals/activity?proposal=${id}`);
  const step = (who: Page, text: RegExp) => who.locator(".log li").filter({ hasText: text }).first();
  await expect(step(page, /approved/)).toContainText("by approver@test.local");
  await expect(step(page, /Changes requested/)).toContainText("by approver@test.local");
  await expect(step(page, /submitted for review/)).toContainText("by you");
  await boss.goto(`/proposals/activity?proposal=${id}`);
  await expect(step(boss, /approved/)).toContainText("by you");
  await expect(step(boss, /submitted for review/)).toContainText("by sales@test.local");
});

test("an approved proposal is the first thing its salesperson sees, ready to send", async ({ page, browser }) => {
  const company = `Zuri ${Date.now()}`;
  await draft(page, company);
  await submit(page);
  const boss = await approver(browser, page.url());
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toBeVisible();
  // A fresh window, as if they had signed out and in again.
  const later = await (await browser.newContext()).newPage();
  await signIn(later, "sales");
  await expect(later.locator(".rows a").filter({ hasText: company })).toBeVisible();
  await later.getByRole("region", { name: "Ready to send" }).getByRole("link", { name: new RegExp(company) }).click();
  await expect(panel(later, "Approved")).toBeVisible();
  await boss.goto("/proposals");
  await expect(boss.getByRole("region", { name: "Approved, not sent" })).toBeVisible();
  await expect(boss.getByRole("region", { name: "Ready to send" })).toHaveCount(0);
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

test("another client's name holds a proposal back until it is taken out", async ({ page, browser }) => {
  const other = `Zuma Logistics ${Date.now()}`;
  await draft(page, other);
  const second = await (await browser.newContext()).newPage();
  await draft(second, "Name Check Co");
  await button(second, "Edit Introduction").click();
  const box = second.getByRole("textbox", { name: /Introduction/ });
  const before = await box.inputValue();
  await box.fill(`${before} We did the same for ${other}.`);
  await button(second, "Save").click();
  await expect(second.getByText(`“${other}” is another client.`).first()).toBeVisible();
  await expect(button(second, "Submit for review")).toHaveCount(0);
  await button(second, "Edit Introduction").click();
  await box.fill(before);
  await button(second, "Save").click();
  await expect(button(second, "Submit for review")).toBeVisible();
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

test("the client opens the approved text and its PDF without signing in, until the approval is cancelled", async ({ page, browser }) => {
  await draft(page, "Link & Co");
  await submit(page);
  await expect(button(page, "Make client link")).toHaveCount(0);
  const boss = await approver(browser, page.url());
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toBeVisible();
  await page.reload();
  await button(page, "Make client link").click();
  const link = await page.getByRole("link", { name: "Open client page" }).getAttribute("href");
  await boss.reload();
  await expect(boss.getByRole("region", { name: "Client link" })).toHaveCount(0);      // only the sender holds it

  const client = await (await browser.newContext()).newPage();
  await client.goto(link!);
  await expect(client.getByRole("heading", { level: 1 })).toHaveText("Proposal for Link & Co");
  await expect(client.getByText("₦4,500,000")).toBeVisible();
  await expect(client.getByText("@brightpath.example")).toHaveCount(0);
  const waiting = client.waitForEvent("download");
  await client.getByRole("link", { name: "Download PDF" }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toBe("Koya proposal - Link & Co.pdf");
  const reply = await client.request.get(`${link}/pdf`);
  expect(reply.headers()).toMatchObject({ "content-type": "application/pdf", "cache-control": "private, no-store", "referrer-policy": "no-referrer" });
  expect((await reply.body()).subarray(0, 5).toString()).toBe("%PDF-");

  await button(page, "Change it").click();
  await expect(page.getByText("The client link stops working.")).toBeVisible();
  await button(page, "Reopen it").click();
  await expect(button(page, "Submit for review")).toBeVisible();
  await client.reload();
  await expect(client.getByRole("heading", { name: "This link isn't open any more" })).toBeVisible();
  expect((await client.request.get(`${link}/pdf`)).status()).toBe(404);
});

test("a closed link stops working, and a new one can be made", async ({ page, browser }) => {
  await draft(page, "Closed Co");
  await submit(page);
  const boss = await approver(browser, page.url());
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toBeVisible();
  await page.reload();
  await button(page, "Make client link").click();
  const open = page.getByRole("link", { name: "Open client page" });
  const first = await open.getAttribute("href");
  await button(page, "Close link").click();
  await button(page, "Make client link").click();
  expect(await open.getAttribute("href")).not.toBe(first);
  await page.goto(first!);
  await expect(page.getByRole("heading", { name: "This link isn't open any more" })).toBeVisible();
});

test("a character the PDF can't show is caught before review", async ({ page }) => {
  await draft(page, "Emoji Co");
  await button(page, "Edit Introduction").click();
  await page.getByRole("textbox", { name: "Introduction" }).fill("Hello 🚀");
  await button(page, "Save").click();
  await button(page, "Submit for review").click();
  await expect(alert(page)).toContainText("The PDF can't show “🚀”. Take it out first.");
});

test("the bell tells each person when a proposal needs them", async ({ page, browser }) => {
  const company = `Bell ${Date.now()}`;
  await draft(page, company);
  await submit(page);
  const bell = (p: Page) => p.getByRole("button", { name: /^Notifications/ });
  const boss = await (await browser.newContext()).newPage();
  await signIn(boss, "approver");
  await expect(bell(boss)).toHaveAccessibleName(/\d+ unread/);
  await bell(boss).click();
  const notice = boss.getByRole("dialog", { name: "Notifications" }).getByRole("link", { name: new RegExp(company) });
  await expect(notice).toContainText("Waiting for your review");
  await notice.click();
  await expect(button(boss, "Approve")).toBeVisible();
  await expect(boss.getByRole("dialog", { name: "Notifications" })).toBeHidden();
  await button(boss, "Approve").click();
  await expect(panel(boss, "Approved")).toContainText("By you");

  // The salesperson's tab was in the background and looks again when it comes back.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("status").getByRole("link", { name: new RegExp(company) })).toContainText("Approved, ready to send");   // the pop-up
  await expect(bell(page)).toHaveAccessibleName(/unread/);
  await bell(page).click();
  const list = page.getByRole("dialog", { name: "Notifications" });
  await expect(list.getByRole("link", { name: new RegExp(company) })).toContainText("Approved, ready to send");
  await list.getByRole("button", { name: "Mark all read" }).click();
  await expect(bell(page)).toHaveAccessibleName("Notifications");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
});

test("the activity log shows what happened, to the people it concerns", async ({ page, browser }) => {
  const company = `Overloaded ${Date.now()}`;                       // the stand-in for Claude fails on this name
  await expect(draft(page, company)).rejects.toThrow();
  const id = page.url().match(/proposals\/([0-9a-f-]{36})/)![1];
  await page.getByRole("link", { name: "Activity", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Activity", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Problems", exact: true }).click();
  await expect(page).toHaveURL(/show=problems/);
  await expect(page.locator(".log li").filter({ hasText: company }).first()).toContainText(/Problem:.*reference \d+/);
  await expect(page.locator(".log li").filter({ hasNotText: "reference" })).toHaveCount(0);

  await page.goto(`/proposals/activity?proposal=${id}`);
  await expect(page.locator(".log li").first()).toContainText(company);
  const names = await page.locator(".log li .note a").allTextContents();
  expect(new Set(names)).toEqual(new Set([company]));

  // Someone else sees nothing about it, and odd addresses are harmless.
  const stranger = await (await browser.newContext()).newPage();
  await signIn(stranger, "sales2");
  await stranger.goto(`/proposals/activity?proposal=${id}`);
  await expect(stranger.getByRole("heading", { name: "Nothing yet" })).toBeVisible();
  await stranger.goto("/proposals/activity?proposal=x'--&page=9999&show=zzz");
  await expect(stranger.locator(".log li").first()).toBeVisible();
});
