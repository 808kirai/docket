// The officer persona, against the hosted Supabase the user seeded. Not yet run against hosted.
// Logins default to the seeded officer and senior officer, with DEMO_USER_PASSWORD from web/.env.local. The
// four-eyes flow approves the drafted order from the setup step, so it CHANGES the demo database: run
// DASHBOARD_DATA=1 make seed again before each run (see e2e/README.md).
import { expect, test, type Page } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/staff/sign-in");
  await page.getByLabel(en("staff.email")).fill(email);
  await page.getByLabel(en("staff.password")).fill(password);
  await page.getByRole("button", { name: en("staff.submit") }).click();
}

test("an officer signs in and sees the case queue", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto("/staff/queue");
  await expect(page.getByRole("heading", { name: en("officer.queue.title") })).toBeVisible();
});

test("two officers: the same officer cannot approve twice; a second officer completes the approval", async ({ browser }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD", "E2E_SENIOR_EMAIL", "E2E_SENIOR_PASSWORD");
  const draftPath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  const approve = en("officer.case.approve");
  const first = await browser.newContext();
  const second = await browser.newContext();
  const a = await first.newPage();
  const b = await second.newPage();

  await signIn(a, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await a.goto(draftPath);
  await a.getByRole("button", { name: approve }).click();
  await expect(a.getByText(en("officer.case.recorded"), { exact: true })).toBeVisible();
  // One approval is not enough: the draft is still a draft.
  await expect(a.locator("li").filter({ hasText: en("officer.draft.status.draft") })).toBeVisible();

  // The same officer approves again: refused, and the page says so.
  await a.getByRole("button", { name: approve }).click();
  await expect(a.getByText(en("officer.error.approval_not_recorded"), { exact: true })).toBeVisible();

  await signIn(b, env.E2E_SENIOR_EMAIL, env.E2E_SENIOR_PASSWORD);
  await b.goto(draftPath);
  await b.getByRole("button", { name: approve }).click();
  await expect(b.locator("li").filter({ hasText: en("officer.draft.status.approved") })).toBeVisible();

  await first.close();
  await second.close();
});
