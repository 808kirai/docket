// The advocate persona: a reply by the link the setup step issued for a case awaiting a reply. Not yet run against hosted.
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

// Fixme: this would send a reply into the hosted demo database. It is not written yet, because the form's required
// fields for the seeded payments have not been checked against a run. Un-fixme it on the first hosted run, after the
// link check above passes. It also changes the demo, so run DASHBOARD_DATA=1 make seed again afterwards.
test.fixme("an advocate's reply is saved and the case moves on", async () => {});
