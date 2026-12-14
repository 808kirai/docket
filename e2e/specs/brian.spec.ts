// The demo script for Brian (plan.md, the demo script): the advocate replies late, and the officer routes the case to
// IHADR. Brian's case is ACC/2026/000001; the setup step makes his reply link and staff page (fixtures brianRespondPath,
// brianCasePath), so the flow never picks another case. The flow changes the demo database and moves the demo clock:
// run DASHBOARD_DATA=1 make seed afterwards (e2e/README.md).
import { expect, test, type Browser, type Page } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";
import { createRest } from "../../web/lib/advocate-link/rest";
import { APP_SETTINGS } from "../../web/lib/config/app-settings";

// Brian's answer is due on 2026-12-14 (the seed's last day). The clock moves past it with DEMO_SKIP_DAYS in
// db/seed/demo-date.ts, so the advocate's reply below is a late one, and the reply is still accepted.
const DEMO_SKIP_DAYS = 15;

/** The clock's day select, inside the Demo clock region (not found by its label alone). */
function clockDays(page: Page) {
  return page.getByRole("region", { name: en("officer.clock.title"), exact: true }).locator('select[name="days"]');
}

async function skipClock(page: Page, days: number) {
  await clockDays(page).selectOption(String(days));
  await page.getByRole("button", { name: en("officer.clock.submit"), exact: true }).click();
  // The move is written, then the timer job runs (a counted skip in DEMO_MODE), so the message can come after a while.
  await expect(page.getByText(en("officer.clock.done"), { exact: true })).toBeVisible({ timeout: 60_000 });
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

// The two Brian tests share one group, so the group's timeout covers each (a test's own setTimeout did not hold in run 15).
test.describe("Brian's demo script", () => {
test.describe.configure({ timeout: 420_000 });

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
  await expect(clockDays(page)).toBeVisible({ timeout: 60_000 });
  await skipClock(page, DEMO_SKIP_DAYS);

  // 2. The advocate replies late, admitting every payment in full.
  await advocateAdmitsInFull(browser, respondPath);

  // 3. The officer sees the reply and records the IHADR route.
  await page.goto(casePath);
  await expect(page.getByText(`${en("officer.case.status")}: ${en("officer.status.advocate_responded")}`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: en("officer.case.start_review"), exact: true }).click();
  await expect(page.getByText(`${en("officer.case.status")}: ${en("officer.status.ledger_review")}`, { exact: true })).toBeVisible();
  const routeForm = page.locator("form").filter({ has: page.getByRole("button", { name: en("officer.case.route_submit") }) });
  await routeForm.locator('select[name="route"]').selectOption("53_5_ihadr");
  await routeForm.getByRole("button", { name: en("officer.case.route_submit") }).click();
  await expect(page.getByText(`${en("officer.case.status")}: ${en("officer.status.ihadr")}`, { exact: true })).toBeVisible();
});

// The missed second instalment (plan.md, the demo script). It starts from the case the test above left in IHADR. The
// officer saves a settlement of two instalments (typed by the test: fixed synthetic amounts, never worked out here),
// confirms the first payment, and moves the demo clock past the second due date plus the grace days. A counted skip in
// DEMO_MODE runs the timer job once (lib/timers/after-skip), so the last skip reopens the case; no separate run is made.

const DAY_MS = 86_400_000;
const NAIROBI_OFFSET_MS = 3 * 3_600_000;
const CLOCK_CHOICES = [1, 3, 15, 30]; // CLOCK_DAY_CHOICES in web/lib/officer/clock.ts; the select offers only these.

/** The clock skips that move the demo clock at least `days`, from the choices the select offers. */
function skipsCovering(days: number): number[] {
  const skips: number[] = [];
  let left = days;
  while (left > 0) {
    const choice = CLOCK_CHOICES.find((c) => c >= left) ?? CLOCK_CHOICES[CLOCK_CHOICES.length - 1]!;
    skips.push(choice);
    left -= choice;
  }
  return skips;
}

function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

test("Brian misses the second instalment at demo day T+42 and his case reopens", async ({ page }) => {
  test.setTimeout(420_000);
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
  const casePath = requireFixture("brianCasePath", "DASHBOARD_DATA=1 make seed");

  // The demo day: today in Nairobi plus the offset the demo clock holds in the database.
  const rest = createRest({ url: env.NEXT_PUBLIC_SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY });
  const [clock] = await rest.select("timer_state", "select=demo_offset_days&limit=1");
  const offsetDays = Number(clock?.demo_offset_days ?? 0);
  const realNowMs = Date.now() + NAIROBI_OFFSET_MS;
  const demoNowMs = realNowMs + offsetDays * DAY_MS;
  const demoToday = new Date(demoNowMs).toISOString().slice(0, 10);
  const lastDayFirst = addDays(demoToday, 5);
  const lastDaySecond = addDays(demoToday, 10);

  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ACC/2026/000001", { timeout: 60_000 });
  // The case must be in IHADR: the test above puts it there. Anything else means that test did not run first.
  await expect(page.getByRole("heading", { name: en("officer.settlement.title"), exact: true })).toBeVisible({ timeout: 30_000 });

  // 1. The officer saves the agreed settlement: two instalments of KSh 15,000, typed here.
  await page.getByLabel(en("officer.settlement.terms"), { exact: true }).fill("Synthetic instalment terms, invented for the e2e test.");
  const amounts = page.getByLabel(en("officer.settlement.amount"), { exact: true });
  const dates = page.getByLabel(en("officer.settlement.due"), { exact: true });
  await amounts.nth(0).fill("15,000");
  await dates.nth(0).fill(lastDayFirst);
  await amounts.nth(1).fill("15,000");
  await dates.nth(1).fill(lastDaySecond);
  await page.getByRole("button", { name: en("officer.settlement.submit"), exact: true }).click();
  await expect(page.getByText(`${en("officer.case.status")}: ${en("officer.status.settlement_tracking")}`, { exact: true })).toBeVisible({ timeout: 30_000 });

  // 2. The officer confirms the first payment (the first unpaid row is the first instalment: earliest due first).
  await page.getByRole("button", { name: en("officer.payment.confirm"), exact: true }).first().click();
  await expect(page.getByText(en("officer.payment.confirmed"), { exact: true })).toBeVisible();

  // 3. The clock moves past the second due date plus the grace days (APP_SETTINGS, not a fixed number here).
  // Missed = due_at + grace, and due_at is 00:00 Nairobi the day after the last day to pay.
  const dueSecondMs = Date.parse(`${addDays(lastDaySecond, 1)}T00:00:00+03:00`);
  const neededDays = Math.ceil((dueSecondMs + APP_SETTINGS.instalmentGraceDays * DAY_MS - demoNowMs) / DAY_MS) + 1;
  for (const days of skipsCovering(Math.max(neededDays, 1))) {
    await page.goto(casePath, { waitUntil: "domcontentloaded" });
    await clockDays(page).selectOption(String(days));
    await page.getByRole("button", { name: en("officer.clock.submit"), exact: true }).click();
    await expect(page.getByText(en("officer.clock.done"), { exact: true })).toBeVisible({ timeout: 60_000 });
  }

  // 4. The officer sees the case reopened, with the missed notice. The last skip ran the timer job, so the reopen is in.
  await page.goto(casePath, { waitUntil: "domcontentloaded" });
  await expect(page.getByText(`${en("officer.case.status")}: ${en("officer.status.reopened")}`, { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("alert").filter({ hasText: en("instalment.missed.notice") })).toBeVisible();
});
});
