// The queue search box: a number that cannot exist shows the no-match line, and text in the wrong form shows the hint.
// Only the reference is searched. The check uses no case data, so it does not depend on the seed.
// The officer login comes from web/.env.local and is never printed; the test skips with the reason if it is not set.
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("the queue search shows no case for a number that does not exist, and a hint for text in the wrong form", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto("/staff/queue", { waitUntil: "domcontentloaded", timeout: 90_000 });

  await page.getByLabel(en("officer.queue.search.label")).fill("999999");
  await page.getByRole("button", { name: en("officer.queue.search.button"), exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/queue\?q=999999$/);
  await expect(page.getByText(en("officer.queue.search.none"), { exact: true })).toBeVisible({ timeout: 60_000 });

  await page.getByLabel(en("officer.queue.search.label")).fill("ACC/26/x");
  await page.getByRole("button", { name: en("officer.queue.search.button"), exact: true }).click();
  await expect(page.getByText(en("officer.queue.search.hint"), { exact: true })).toBeVisible({ timeout: 60_000 });
});
