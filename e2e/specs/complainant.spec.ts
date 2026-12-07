// The complainant persona: the intake pages. Not yet run against hosted.
import { expect, test } from "@playwright/test";

test("a complainant opens the intake and sees the assistant section", async ({ page }) => {
  await page.goto("/intake");
  // "Ask the assistant" is intake.chatHeading in web/lib/i18n/en.json, the first section of the intake form.
  await expect(page.getByRole("heading", { name: "Ask the assistant" })).toBeVisible();
});

test.fixme("a complainant saves the complaint and gets a file reference", async () => {
  // Needs #75 (the save step and the file reference). Keep fixme until #75 is merged.
});
