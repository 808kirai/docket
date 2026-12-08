// The demo clock on the officer's case page (PR #84, on main). Demo only: moving the clock changes the demo's timers
// and is written to the audit log. Run DASHBOARD_DATA=1 make seed again afterwards (see e2e/README.md).
import { expect, test } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("an officer moves the demo clock on by a number of days", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);

  await expect(page.getByRole("heading", { name: en("officer.clock.title"), exact: true })).toBeVisible();
  test.skip(
    await page.getByText(en("officer.clock.off"), { exact: true }).isVisible(),
    "The demo clock is not switched on in this copy of the database.",
  );

  await page.getByLabel(en("officer.clock.days"), { exact: true }).fill("1");
  await page.getByRole("button", { name: en("officer.clock.submit"), exact: true }).click();
  await expect(page.getByText(en("officer.clock.done"), { exact: true })).toBeVisible();
});

test("the demo clock refuses a number of days that is not a whole number from 1 to 365", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);

  test.skip(
    await page.getByText(en("officer.clock.off"), { exact: true }).isVisible(),
    "The demo clock is not switched on in this copy of the database.",
  );

  // A refused entry does not move the clock, so this check is safe to repeat.
  await page.getByLabel(en("officer.clock.days"), { exact: true }).fill("0");
  await page.getByRole("button", { name: en("officer.clock.submit"), exact: true }).click();
  await expect(page.getByText(en("officer.clock.days_invalid"), { exact: true })).toBeVisible();
});
