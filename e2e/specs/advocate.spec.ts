// The advocate persona: a reply by the link the setup step issued for a case awaiting a reply. Not yet run against hosted.
import { expect, test } from "@playwright/test";
import { requireFixture } from "./env";

test("an advocate opens the notice link and sees the payments to answer", async ({ page }) => {
  const respondPath = requireFixture("respondPath", "DASHBOARD_DATA=1 make seed");
  await page.goto(respondPath);
  await expect(page.getByRole("heading", { name: "Reply to a complaint" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send my reply" })).toBeVisible();
});

test.fixme("an advocate's reply is saved and the case moves on", async () => {
  // Needs the reply form submitted against hosted; left for the first hosted run, after the link check passes.
});
