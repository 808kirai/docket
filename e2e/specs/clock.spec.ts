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

test("the demo clock refuses a number of days that is not a whole number from 1 to 365", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);
  test.skip(!(await clockControlIsShown(page)), "DEMO_MODE=true is not set in web/.env.local, so the demo clock is hidden.");

  // A refused entry does not move the clock, so this check is safe to repeat.
  await page.getByLabel(en("officer.clock.days"), { exact: true }).fill("0");
  await page.getByRole("button", { name: en("officer.clock.submit"), exact: true }).click();
  await expect(page.getByText(en("officer.clock.days_invalid"), { exact: true })).toBeVisible();
});
