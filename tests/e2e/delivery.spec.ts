// The email to the client, sent to a stand-in mail server that can fail on demand: node dev/fake-mail.mjs
import { expect, test, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Before every test: all tests share one account, and its limit of 30 Claude requests a day.
test.beforeEach(() => {
  execFileSync("psql", ["-q", "postgresql://postgres@127.0.0.1:54322/postgres", "-c",
    "update public.ai_calls set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day' and (status <> 'running' or started_at < now() - interval '1 minute')"]);
  execFileSync("psql", ["-q", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", "update public.deliveries set started_at = started_at - interval '2 days' where started_at > now() - interval '1 day'"]);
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
const alert = (page: Page) => page.locator("main").getByRole("alert").filter({ hasText: /\w/ });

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
const inbox = (company: string) => readFileSync("/tmp/w3-mail.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l) as { to: string; raw: string }).filter((m) => m.raw.includes(company));
/** Undoes the line folding that email uses. */
const plain = (raw: string) => raw.replace(/=\r\n/g, "").replace(/=3D/g, "=");

test("on a phone, the email preview opens with its buttons in view", async ({ page, browser }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await approved(page, browser, `Phone ${Date.now()}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: "Send to client" }).click();
  await expect(button(page, "Send email")).toBeInViewport({ ratio: 1 });
});

test("the client gets one email with a link that opens the approved text", async ({ page, browser }) => {
  const company = `Mailed ${Date.now()}`;
  const boss = await approved(page, browser, company);
  await button(page, "Send to client").click();
  await expect(bar(page, "Send to ada@client.example?")).toBeVisible();
  await expect(page.getByText(`Proposal for ${company}`)).toBeVisible();
  await expect(page.frameLocator(".mail iframe").getByRole("heading", { name: company })).toBeVisible();
  await expect(page.frameLocator(".mail iframe").getByText("A private link, made when you send it")).toBeVisible();
  await button(page, "Send email").dblclick();
  await expect(bar(page, "Sent")).toBeVisible();
  await expect(page.getByText(/^To ada@client\.example, /)).toBeVisible();

  const mails = inbox(company);
  expect(mails).toHaveLength(1);
  expect(mails[0].raw).toContain("Koya Talent");
  const link = plain(mails[0].raw).match(/\/p\/[0-9a-f]{64}/)![0];
  const client = await (await browser.newContext()).newPage();
  await client.goto(link);
  await expect(client.getByRole("heading", { level: 1 })).toContainText(company);

  await boss.reload();
  await expect(bar(boss, "Sent")).toBeVisible();
  await expect(button(boss, "Ask for changes")).toHaveCount(0);

  // The client wants something different: the old link closes.
  await button(page, "Change it").click();
  await expect(bar(page, "Write a new version?")).toBeVisible();
  await button(page, "Reopen it").click();
  await expect(button(page, "Submit for review")).toBeVisible();
  await client.reload();
  await expect(client.getByText(company)).toHaveCount(0);
});

for (const [who, says] of [["nobody", /refused this address/], ["busy", /busy. Try again/], ["spam", /refused the email/]] as const) {
  test(`a refused email says why and can be tried again (${who})`, async ({ page, browser }) => {
    const company = `Bounced ${who} ${Date.now()}`;
    await approved(page, browser, company, `${who}@client.example`);
    await send(page);
    await expect(bar(page, "Not sent")).toBeVisible();
    await expect(page.getByText(says)).toBeVisible();
    await expect(button(page, "Try again")).toBeVisible();
    await button(page, "Change it").click();                      // to correct the address
    await button(page, "Reopen it").click();
    await expect(button(page, "Submit for review")).toBeVisible();
    expect(inbox(company)).toHaveLength(0);
  });
}

test("an unclear answer asks a person, and is never sent again by itself", async ({ page, browser }) => {
  const company = `Dropped ${Date.now()}`;
  await approved(page, browser, company, "dropped@client.example");
  await send(page);
  await expect(bar(page, "Did the email go out?")).toBeVisible();
  await page.reload();
  await expect(button(page, "Try again")).toHaveCount(0);
  expect(inbox(company)).toHaveLength(1);                          // it did go out, which is why resending would be wrong
  await button(page, "Yes, it's there").click();
  await expect(bar(page, "Sent")).toBeVisible();
});

test("two tabs sending at once send one email", async ({ page, browser }) => {
  const company = `Twice ${Date.now()}`;
  await approved(page, browser, company, "slow@client.example");
  const other = await page.context().newPage();
  await other.goto(page.url());
  await Promise.all([send(page), send(other)]);
  await expect(bar(page, "Sent")).toBeVisible({ timeout: 15000 });
  await other.reload();
  await expect(bar(other, "Sent")).toBeVisible({ timeout: 15000 });
  expect(inbox(company)).toHaveLength(1);
});

test("a send that was cut off is noticed from any page, and the salesperson is told", async ({ page, browser }) => {
  await approved(page, browser, `Cut off ${Date.now()}`);
  const id = page.url().match(/proposals\/([^/]+)/)![1];
  const print = `(select approved_fingerprint from public.proposals where id = '${id}')`;
  execFileSync("psql", ["-q", "postgresql://postgres@127.0.0.1:54322/postgres", "-c", `
    insert into public.shares (proposal_id, version_number, fingerprint, created_by) select id, approved_version, approved_fingerprint, owner_id from public.proposals where id = '${id}';
    insert into public.deliveries (proposal_id, share_id, version_number, fingerprint, recipient, actor_id, started_at)
      select '${id}', max(s.id), 1, ${print}, 'ada@client.example', (select owner_id from public.proposals where id = '${id}'), now() - interval '3 minutes' from public.shares s where proposal_id = '${id}';
    update public.proposals set status = 'sending', updated_at = now() - interval '3 minutes' where id = '${id}'`]);
  await page.goto("/proposals/new");
  const bell = page.getByRole("button", { name: /^Notifications, / });
  await bell.click();
  await expect(page.getByRole("dialog").getByRole("link", { name: /Cut off/ }).first()).toContainText("Check if the email went out");
  await page.goto(`/proposals/${id}/proposal`);
  await button(page, "No, it isn't there").click();
  await expect(button(page, "Try again")).toBeVisible();
});

test("an address that isn't on the list is refused before anything is sent", async ({ page, browser }) => {
  const company = `Stranger ${Date.now()}`;
  await approved(page, browser, company, "stranger@elsewhere.example");
  await send(page);
  await expect(alert(page)).toContainText("only emails addresses on its list");
  await expect(panel(page, "Client link").getByRole("button", { name: "Make client link" })).toBeVisible();
  expect(inbox(company)).toHaveLength(0);
});
