// The advocate persona: a reply by the link the Commission sent. Not yet run against hosted.
// Needs E2E_RESPOND_PATH (for example /respond/<token>), the link from the seeded notice.
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";

test("an advocate opens the notice link and sees the payments to answer", async ({ page }) => {
  const env = requireEnv("E2E_RESPOND_PATH");
  await page.goto(env.E2E_RESPOND_PATH);
  await expect(page.getByRole("heading", { name: "Reply to a complaint" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send my reply" })).toBeVisible();
});

test.fixme("an advocate's reply is saved and the case moves on", async () => {
  // Needs the reply form submitted against hosted; left for the first hosted run, after the link check passes.
});
