// The officer persona, against the hosted Supabase the user seeded. Not yet run against hosted.
// Logins default to the seeded officer and senior officer, with DEMO_USER_PASSWORD from web/.env.local. The
// four-eyes flow approves the drafted order from the setup step, so it CHANGES the demo database: run
// DASHBOARD_DATA=1 make seed again before each run (see e2e/README.md).
import { expect, test } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("an officer signs in and sees the case queue", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto("/staff/queue");
  await expect(page.getByRole("heading", { name: en("officer.queue.title") })).toBeVisible();
});

test("two officers: the same officer cannot approve twice; a second officer completes the approval", async ({ browser }) => {
  // Two sign-ins and five actions, each waiting for the page: more than the default 30 s on a slow machine.
  test.setTimeout(180_000);
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD", "E2E_SENIOR_EMAIL", "E2E_SENIOR_PASSWORD");
  const draftPath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  const approve = en("officer.case.approve");
  const first = await browser.newContext();
  const second = await browser.newContext();
  const a = await first.newPage();
  const b = await second.newPage();

  try {
    // The draft is made the way the demo makes one: officer A uses the create-draft control on the case page.
    await signIn(a, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
    await a.goto(draftPath);
    await a.getByLabel(en("officer.draft.kind")).selectOption("fee_note_order");
    await a.getByRole("button", { name: en("officer.draft.create") }).click();
    // The create-draft action redirects back to the page; on a slow dev server the page can still be rendering for a while.
    await expect(a.getByText(en("officer.draft.created"), { exact: true })).toBeVisible({ timeout: 60_000 });

    // Approve the draft just made (its row is the one that shows the draft status).
    // Only the Drafts section, and its newest row: earlier runs can leave drafts on the same case.
    const draftsOf = (page: typeof a) => page.locator("section").filter({ has: page.getByRole("heading", { name: en("officer.case.drafts"), exact: true }) });
    const draftRow = () => draftsOf(a).locator("li").filter({ hasText: en("officer.draft.status.draft") }).last();
    await expect(draftRow().getByRole("button", { name: approve })).toBeVisible({ timeout: 60_000 });
    await draftRow().getByRole("button", { name: approve }).click();
    await expect(a.getByText(en("officer.case.recorded"), { exact: true })).toBeVisible();
    // One approval is not enough: the draft is still a draft.
    await expect(draftRow()).toBeVisible();

    // The same officer approves again: refused, and the page says so.
    await draftRow().getByRole("button", { name: approve }).click();
    await expect(a.getByText(en("officer.error.approval_not_recorded"), { exact: true })).toBeVisible();

    await signIn(b, env.E2E_SENIOR_EMAIL, env.E2E_SENIOR_PASSWORD);
    await b.goto(draftPath);
    await draftsOf(b).locator("li").filter({ hasText: en("officer.draft.status.draft") }).last().getByRole("button", { name: approve }).click();
    await expect(draftsOf(b).locator("li").filter({ hasText: en("officer.draft.status.approved") }).last()).toBeVisible();
  } finally {
    // A test that fails part way must not leave a browser open, and an already-closed context is not an error here.
    await first.close().catch(() => {});
    await second.close().catch(() => {});
  }
});
