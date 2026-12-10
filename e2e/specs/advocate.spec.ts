// The advocate persona: a reply by the link the setup step issued for a case awaiting a reply. Writes one reply to the
// hosted demo database, so run DASHBOARD_DATA=1 make seed again afterwards (e2e/README.md).
import { expect, test } from "@playwright/test";
import { requireFixture } from "./env";
import { en } from "../support/strings";

test("an advocate opens the notice link and sees the payments to answer", async ({ page }) => {
  const respondPath = requireFixture("respondPath", "DASHBOARD_DATA=1 make seed");
  // The dev server compiles a page on its first request, which can take longer than the 'load' event allows on a slow
  // machine (the page itself rendered in the hosted run). So wait for the document, then for the heading, with room.
  await page.goto(respondPath, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.getByRole("heading", { name: en("respond.title") })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: en("respond.submit") })).toBeVisible();
});

test("an advocate's reply is saved and the case moves on", async ({ page }) => {
  test.setTimeout(180_000);
  const respondPath = requireFixture("respondPath", "DASHBOARD_DATA=1 make seed");
  await page.goto(respondPath, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.getByRole("button", { name: en("respond.submit") })).toBeVisible({ timeout: 60_000 });

  // Admit every payment in full. The form needs a position for each line; admitting in full needs no amount.
  const positions = page.locator('input[type="radio"][name^="position_"][value="admit"]');
  const count = await positions.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await positions.nth(i).check();

  await page.getByRole("button", { name: en("respond.submit") }).click();
  await expect(page.getByRole("status").filter({ hasText: en("respond.done") })).toBeVisible();
});
