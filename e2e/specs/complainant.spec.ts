// The complainant persona: the intake pages. Not yet run against hosted.
import { expect, test } from "@playwright/test";
import { en } from "../support/strings";

test("a complainant opens the intake and sees the assistant section", async ({ page }) => {
  await page.goto("/intake");
  await expect(page.getByRole("heading", { name: en("intake.chatHeading") })).toBeVisible();
});

// Fixme: #75 (the save step) is on main. What is left is the test itself: saving needs every required answer filled in
// (intake.saveNotReady shows otherwise), and the server needs INTAKE_ID_KEY set (web/.env.local) to issue the file
// reference and PIN. The full set of answers has not been written or run. Saving also adds a complaint to the
// hosted demo database, so it needs DASHBOARD_DATA=1 make seed again afterwards.
test.fixme("a complainant saves the complaint and gets a file reference", async () => {});
