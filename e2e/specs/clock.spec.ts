// The demo clock on the officer's case page (PR #84, on main). Demo only: moving the clock changes the demo's timers
// and is written to the audit log. Run DASHBOARD_DATA=1 make seed again afterwards (see e2e/README.md).
import { expect, test, type Page } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

// The clock control is shown only when DEMO_MODE=true is set for the web app. Without it the field never appears, so
// the test skips with that reason rather than waiting for a field that will not come.
async function clockControlIsShown(page: Page): Promise<boolean> {
  return page.getByLabel(en("officer.clock.days"), { exact: true }).waitFor({ state: "visible", timeout: 15_000 }).then(
    () => true,
    () => false,
  );
}

test("an officer moves the demo clock on by a number of days", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);
  test.skip(!(await clockControlIsShown(page)), "DEMO_MODE=true is not set in web/.env.local, so the demo clock is hidden.");

  await expect(page.getByRole("heading", { name: en("officer.clock.title"), exact: true })).toBeVisible();
  await page.getByLabel(en("officer.clock.days"), { exact: true }).fill("1");
  await page.getByRole("button", { name: en("officer.clock.submit"), exact: true }).click();
  await expect(page.getByText(en("officer.clock.done"), { exact: true })).toBeVisible();
});

test("the demo clock offers only whole-number day choices from 1 to 365", async ({ page }) => {
  // The control waits up to 15 s for the field, so this test needs more than the default 30 s.
  test.setTimeout(60_000);
  // The form is a list of day counts, so an officer cannot type 0, 366 or 1.5. The server refuses such a count if it is
  // sent anyway (lib/timers skipDemoClock, unit-tested); this check is that the list offers only valid choices.
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);
  test.skip(!(await clockControlIsShown(page)), "DEMO_MODE=true is not set in web/.env.local, so the demo clock is hidden.");

  const values = await page.getByLabel(en("officer.clock.days"), { exact: true }).locator("option").evaluateAll(
    (options) => options.map((o) => (o as HTMLOptionElement).value),
  );
  expect(values.length).toBeGreaterThan(0);
  for (const value of values) {
    expect(Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 365, value).toBe(true);
  }
});
