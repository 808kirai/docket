// The advocate verification panel on the officer's case page (PR #81, on main). The officer looks the advocate up and
// records "none of these". That writes one verification record to the demo and changes no advocate: run
// DASHBOARD_DATA=1 make seed again afterwards (see e2e/README.md). A case with no advocate is skipped, with the reason.
import { expect, test } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("the officer looks the advocate up and records that none of the candidates is the advocate", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("verifyCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);

  await expect(page.getByRole("heading", { name: en("officer.verify.title"), exact: true })).toBeVisible();
  test.skip(
    await page.getByText(en("officer.verify.no_advocate"), { exact: true }).isVisible(),
    "The drafted case has no advocate linked, so there is nothing to verify.",
  );

  // Look up: the name box is filled with the advocate's name already, so the search runs on it.
  await page.getByRole("button", { name: en("officer.verify.search_button"), exact: true }).click();
  await expect(page.getByRole("heading", { name: en("officer.verify.candidates"), exact: true })).toBeVisible();

  // Choose "none of these" and confirm: the record is written and the page says so.
  await page.getByLabel(en("officer.verify.choose_none"), { exact: true }).check();
  await page.getByRole("button", { name: en("officer.verify.confirm_button"), exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: en("officer.verify.recorded") })).toBeVisible();
});
