import { expect, test, type Page } from "@playwright/test";

const signIn = async (page: Page, who: string, password = `local-only-${who}`) => {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(`${who}@test.local`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
};
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
const unique = () => `Client ${Date.now()}${Math.floor(Math.random() * 1e6)}`;

async function newProposal(page: Page) {
  await page.goto("/proposals/new");
  const company = unique();
  await page.getByLabel("Company name").fill(company);
  await page.getByLabel("Company name").blur();
  await saved(page);
  await expect(page).toHaveURL(/\/proposals\/new\/[0-9a-f-]{36}$/);
  return company;
}

test("sign-in explains each failure", async ({ page }) => {
  await signIn(page, "sales", "wrong");
  await expect(page.getByText("don't match")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("sales@test.local");
  await signIn(page, "norole");
  await expect(page.getByText("no role yet")).toBeVisible();
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  for (const path of ["/", "/proposals", "/proposals/new"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
  }
});

test("typing saves by itself and survives a reload, once", async ({ page }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  const company = await newProposal(page);
  await page.getByLabel("Estimated pricing").fill("₦4,500,000 🚀 é");
  await saved(page);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByLabel("Estimated pricing")).toHaveValue("₦4,500,000 🚀 é");
  await page.getByRole("link", { name: "Proposals", exact: true }).click();
  await expect(page.getByText(company)).toHaveCount(1);
});

test("a second new proposal starts empty", async ({ page }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await newProposal(page);
  await page.getByRole("link", { name: "New proposal" }).click();
  await expect(page.getByLabel("Company name")).toHaveValue("");
});

test("Back shows the latest saved text", async ({ page }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  const company = await newProposal(page);
  await page.getByRole("link", { name: "Proposals", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Proposals", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Company name")).toHaveValue(company);
});

test("two tabs cannot overwrite each other", async ({ page, context }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await newProposal(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel("Client name").fill("From tab two");
  await other.getByLabel("Client name").blur();
  await other.waitForTimeout(1500);
  await page.getByLabel("Client name").fill("From tab one");
  await page.getByLabel("Client name").blur();
  await expect(page.getByText("This proposal changed in another tab")).toBeVisible();
  await expect(page.getByLabel("Client name")).toHaveValue("From tab one");
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(page.getByLabel("Client name")).toHaveValue("From tab two");
});

test("a lost connection keeps the text and can be retried", async ({ page, context }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await newProposal(page);
  await context.setOffline(true);
  await page.getByLabel("Client name").fill("Ada");
  await page.getByLabel("Client name").blur();
  await expect(page.getByText("Not saved.")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("Client name")).toHaveValue("Ada");
});

test("being signed out mid-form loses nothing", async ({ page, context }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await newProposal(page);
  await context.clearCookies();
  await page.getByLabel("Client name").fill("Kept");
  await page.getByLabel("Client name").blur();
  await expect(page.getByText("You've been signed out")).toBeVisible();
  const other = await context.newPage();
  await signIn(other, "sales");
  await expect(other).toHaveURL(/\/proposals$/);
  await page.getByRole("button", { name: "Save your edits" }).click();
  await saved(page);
});

test("warns about a second proposal for the same client and call", async ({ page }) => {
  await signIn(page, "sales2");
  await expect(page).toHaveURL(/\/proposals$/);
  const email = `${Date.now()}@twin.example`;
  for (const round of [1, 2]) {
    await newProposal(page);
    await page.getByLabel("Client email").fill(email);
    await page.getByLabel("Date of call").fill("2026-12-22");
    await page.getByLabel("Date of call").blur();
    await page.waitForTimeout(1500);
    await expect(page.getByText("You already have a proposal")).toHaveCount(round - 1);
  }
});

test("script typed into a field stays text", async ({ page }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await page.goto("/proposals/new");
  await page.getByLabel("Company name").fill("<img src=x onerror=document.title='hacked'>");
  await page.getByLabel("Company name").blur();
  await saved(page);
  await page.goto("/proposals");
  await expect(page.getByText("<img src=x").first()).toBeVisible();
  await expect(page).not.toHaveTitle("hacked");
});

test("another salesperson's proposal looks like it doesn't exist", async ({ page, browser }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await newProposal(page);
  const stranger = await (await browser.newContext()).newPage();
  await signIn(stranger, "sales2");
  await expect(stranger).toHaveURL(/\/proposals$/);
  await page.getByRole("link", { name: "Proposals", exact: true }).click();
  await page.locator(".rows a").filter({ hasText: "Draft" }).first().click();
  await expect(page).toHaveURL(/\/proposals\/[0-9a-f-]{36}$/);
  await stranger.goto(page.url());
  await expect(stranger.getByText("We can't find that page")).toBeVisible();
});

test("the stage blocks filter the list", async ({ page }) => {
  await signIn(page, "sales");
  await page.getByRole("link", { name: /Being written/ }).click();
  await expect(page.getByRole("heading", { name: "Being written", exact: true })).toBeVisible();
  await page.goto("/proposals?stage=sent");
  await expect(page.getByRole("heading", { name: "Sent", exact: true })).toBeVisible();
  await page.goto("/proposals?stage=nonsense&stage=x");
  await expect(page.locator(".rows a").first()).toBeVisible();
});

test("a filter clicked straight after signing in shows its list", async ({ browser }) => {
  // The page once stayed empty, depending on the exact moment, so several moments are tried.
  await Promise.all([0, 100, 300, 600].map(async (wait) => {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, "sales");
    const filter = page.getByRole("link", { name: "Being written", exact: true });
    await filter.waitFor();
    await page.waitForTimeout(wait);
    await filter.click();
    await expect(page.getByRole("heading", { name: "Being written", exact: true })).toBeVisible();
  }));
});

test("the list comes in pages of ten, and keeps its filter from page to page", async ({ page }) => {
  test.slow();                                       // about a dozen full page loads
  await signIn(page, "sales2");
  await expect(page).toHaveURL(/\/proposals$/);
  await page.goto("/proposals?stage=writing");
  const pager = page.getByRole("navigation", { name: "Pages of proposals" });
  const names = () => page.locator(".rows.proposals a").evaluateAll((links) => links.map((l) => l.getAttribute("href")));
  await expect(pager).toContainText(/1–10 of \d+/);
  await expect(pager.getByRole("button", { name: "Previous" })).toBeDisabled();
  const first = await names();
  expect(first).toHaveLength(10);
  await pager.getByRole("link", { name: "Next" }).click();
  await expect(pager).toContainText(/11–\d+ of \d+/);
  expect(page.url()).toContain("stage=writing");
  expect((await names()).filter((n) => first.includes(n))).toEqual([]);
  await pager.getByRole("link", { name: "Previous" }).click();
  await expect(pager).toContainText(/1–10 of/);
  // Back returns to the same page and filter, also after looking at both views of a proposal.
  await pager.getByRole("link", { name: "Next" }).click();
  await expect(pager).toContainText(/11–/);
  await page.locator(".rows.proposals a").first().click();
  await page.getByRole("link", { name: "Proposal", exact: true }).click();
  await expect(page).toHaveURL(/\/proposal$/);
  await page.getByRole("link", { name: "Back to proposals" }).click();
  await expect(page).toHaveURL(/stage=writing&page=2$/);
  await expect(pager).toContainText(/11–/);
  // Pages that don't exist lead back to the first one.
  for (const wrong of ["9999", "-3", "abc", "1e99", "2&page=3"]) {
    await page.goto(`/proposals?stage=writing&page=${wrong}`);
    await expect(pager).toContainText(/1–10 of/);
  }
});

test("the password can be shown and hidden, and is hidden again on sign-in", async ({ page }) => {
  await page.goto("/sign-in");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("wrong-password");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("wrong-password");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await page.getByLabel("Email").fill("sales@test.local");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("don't match")).toBeVisible();
  await expect(password).toHaveAttribute("type", "password");
});

// The placeholder is fetched when a row comes into view. A row clicked before that shows a moving line instead.
for (const ready of [true, false]) test(`a slow page shows ${ready ? "a placeholder" : "a moving line on the row"}, then the page`, async ({ page }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  const prefetch = (headers: Record<string, string>) => Boolean(headers["next-router-prefetch"]);
  if (!ready) {
    await page.route((url) => url.searchParams.has("_rsc"), (route) => (prefetch(route.request().headers()) ? route.abort() : route.fallback()));
    await page.reload();
  }
  const row = page.locator(".rows a").filter({ hasText: "Draft" }).first();
  await row.scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  await page.route((url) => url.searchParams.has("_rsc"), async (route) => {
    if (!prefetch(route.request().headers())) await new Promise((done) => setTimeout(done, 1500));
    await route.fallback().catch(() => {});
  });
  await row.click();
  await expect(ready ? page.getByText("Loading", { exact: true }) : row.locator(".pending")).toBeAttached({ timeout: 1400 });
  await expect(page.getByRole("link", { name: "Back to proposals" })).toBeVisible();
});

test("on a phone, a long price leaves room for the company name, and every filter is on screen", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await page.goto("/proposals?q=Harbour");          // "₦3,200,000, half at the start and half at handover"
  const row = page.locator(".rows a").first();
  await expect(row).toContainText("half at the start");
  await expect.poll(async () => (await row.locator("strong").boundingBox())?.height ?? Infinity).toBeLessThan(60);
  for (const filter of await page.getByRole("navigation", { name: "Filter by stage" }).getByRole("link").all()) await expect(filter).toBeInViewport({ ratio: 1 });
});

test("on a phone, the icon bar moves between pages and makes way for the action bar", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveCount(3);
  await nav.getByRole("link", { name: "Activity" }).click();
  await expect(page.getByRole("heading", { name: "Activity", level: 1 })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Activity" })).toHaveAttribute("aria-current", "page");
  // The bar floats over the page, so the last button must be able to scroll clear of it.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const [next, bar] = [await page.getByRole("link", { name: "Next" }).boundingBox(), await nav.boundingBox()];
  expect(next!.y + next!.height).toBeLessThan(bar!.y);
  await nav.getByRole("link", { name: "New proposal" }).click();
  await expect(page.getByLabel("Company name")).toBeVisible();
  await expect(nav).toBeHidden();
  await page.getByRole("link", { name: "Back to proposals" }).click();
  await expect(nav).toBeVisible();
});

test("nothing keeps moving when the device asks for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/sign-in");
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
});

test("search finds a company, and odd characters are harmless", async ({ page }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  const company = await newProposal(page);
  await page.goto("/proposals");
  await page.getByLabel("Search by company or client").fill(company.slice(7).toLowerCase());
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator(".rows a")).toHaveCount(1);
  for (const odd of ['%",status.eq.sent)', "(((", "'; drop table proposals; --", "\\"]) {
    await page.goto(`/proposals?q=${encodeURIComponent(odd)}`);
    await expect(page.getByRole("heading", { name: "Proposals", exact: true })).toBeVisible();
  }
  await page.goto("/proposals?q=no-such-company-anywhere");
  await expect(page.getByRole("heading", { name: "No match" })).toBeVisible();
});

test("the guide counts the notes as they are filled in", async ({ page }) => {
  await signIn(page, "sales");
  await expect(page).toHaveURL(/\/proposals$/);
  await page.goto("/proposals/new");
  await expect(page.getByRole("heading", { name: "0 of 11 filled in" })).toBeVisible();
  await page.getByLabel("Client name").fill("Ada Obi");
  await expect(page.getByRole("heading", { name: "1 of 11 filled in" })).toBeVisible();
});

test("the dashboard numbers match the list, and every action is a real button", async ({ page }) => {
  await signIn(page, "sales");
  const numbers = page.getByRole("region", { name: "Key numbers" });
  const written = Number(await numbers.locator(".figure").first().innerText());
  expect(written).toBeGreaterThan(0);
  await expect(page.getByRole("region", { name: "Pick up next" }).getByRole("link").first()).toHaveAttribute("href", /\/proposals\/[0-9a-f-]{36}(\/proposal)?$/);
  await page.getByRole("link", { name: "Being written", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Being written", exact: true })).toBeVisible();
  await expect(page.locator(".rows a")).toHaveCount(Math.min(written, 10));
  await expect(numbers).toHaveCount(0);
  await page.locator(".rows a").first().click();
  await expect(page.getByRole("navigation", { name: "Proposal steps" })).toBeVisible();
  // No button or link outside running text is underlined, at rest or under the mouse.
  for (const control of await page.locator("main button:visible, main a:visible").all()) {
    await control.hover({ force: true });
    await expect(control).toHaveCSS("text-decoration-line", "none");
  }
});

test("the sidebar says who is signed in, and signs them out", async ({ page }) => {
  await signIn(page, "sales");
  await expect(page.locator(".side-foot")).toContainText("Salesperson");
  await expect(page.locator(".side-foot")).toContainText("sales@test.local");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/proposals");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("on a phone, the account sits behind a tile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await signIn(page, "sales");
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await page.getByRole("button", { name: "Your account" }).click();
  await expect(page.getByText("sales@test.local").filter({ visible: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});
