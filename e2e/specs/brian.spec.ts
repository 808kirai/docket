// The demo script for Brian (plan.md, the demo script): the advocate replies late, and the officer routes the case to
// IHADR. Brian's case is ACC/2026/000001; the setup step makes his reply link and staff page (fixtures brianRespondPath,
// brianCasePath), so the flow never picks another case. The flow changes the demo database and moves the demo clock:
// run DASHBOARD_DATA=1 make seed afterwards (e2e/README.md).
import { expect, test, type Browser, type Page } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

// Brian's answer is due on 2026-12-14 (the seed's last day). The clock moves past it with DEMO_SKIP_DAYS in
// db/seed/demo-date.ts, so the advocate's reply below is a late one, and the reply is still accepted.
const DEMO_SKIP_DAYS = 15;

async function skipClock(page: Page, days: number) {
  await page.getByLabel(en("officer.clock.days"), { exact: true }).selectOption(String(days));
  await page.getByRole("button", { name: en("officer.clock.submit"), exact: true }).click();
  await expect(page.getByText(en("officer.clock.done"), { exact: true })).toBeVisible();
}

async function advocateAdmitsInFull(browser: Browser, respondPath: string) {
  const context = await browser.newContext();
  const advocate = await context.newPage();
  await advocate.goto(respondPath, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(advocate.getByRole("button", { name: en("respond.submit") })).toBeVisible({ timeout: 60_000 });
  // The late-reply notice shows once the answer period has passed. It does not stop the reply.
  await expect(advocate.getByText(en("respond.pastLastDay"))).toBeVisible();
  const positions = advocate.locator('input[type="radio"][name^="position_"][value="admit"]');
  const count = await positions.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await positions.nth(i).check();
  await advocate.getByRole("button", { name: en("respond.submit") }).click();
  await expect(advocate.getByRole("status").filter({ hasText: en("respond.done") })).toBeVisible();
  await context.close();
}

test("Brian's advocate replies late, admitting the full deposit, and the officer accepts IHADR", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const respondPath = requireFixture("brianRespondPath", "DASHBOARD_DATA=1 make seed");
  const casePath = requireFixture("brianCasePath", "DASHBOARD_DATA=1 make seed");

  // 1. The officer moves the demo clock past Brian's last day (DEMO_MODE=true, as in clock.spec.ts).
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath, { waitUntil: "domcontentloaded", timeout: 90_000 });
  // The case page is the first request for the page on a fresh server, so wait for its heading with room, then for the
  // clock, which sits below the other sections.
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ACC/2026/000001", { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: en("officer.clock.title"), exact: true })).toBeAttached({ timeout: 60_000 });
  await expect(page.getByLabel(en("officer.clock.days"), { exact: true })).toBeVisible({ timeout: 30_000 });
  await skipClock(page, DEMO_SKIP_DAYS);

  // 2. The advocate replies late, admitting every payment in full.
  await advocateAdmitsInFull(browser, respondPath);

  // 3. The officer sees the reply and records the IHADR route.
  await page.goto(casePath);
  await expect(page.getByText(`${en("officer.case.status")}: ${en("officer.status.advocate_responded")}`, { exact: true })).toBeVisible();
  const routeForm = page.locator("form").filter({ has: page.getByRole("button", { name: en("officer.case.route_submit") }) });
  await routeForm.locator('select[name="route"]').selectOption("53_5_ihadr");
  await routeForm.getByRole("button", { name: en("officer.case.route_submit") }).click();
  await expect(page.getByText(`${en("officer.case.status")}: ${en("officer.status.ihadr")}`, { exact: true })).toBeVisible();
});

// Not run: the web app has no screen that records a settlement or an instalment payment, and no page shows the
// missed-instalment notice (instalment.missed.notice). So the flow cannot be driven from the UI yet. The reopen itself
// is tested in db/tests/ihadr.test.ts. Un-fixme this once a settlement screen exists.
test.fixme("Brian misses the second instalment at demo day T+42 and his case reopens", async () => {});
