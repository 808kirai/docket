// The not-found page. An old case link (after a reseed) shows the page with the way back to the queue, not Next's plain
// 404. The officer login comes from web/.env.local and is never printed; the test skips with the reason if it is not set.
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("an unknown case id shows the not-found page, with a way back to the queue", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  // A UUID that is not a case in the demo.
  await page.goto("/staff/cases/00000000-0000-4000-8000-000000000000", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.getByRole("heading", { level: 1, name: en("notFound.title") })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: en("officer.case.backToQueue"), exact: true })).toHaveAttribute("href", "/staff/queue");
});

test("an address that is not in the app shows the not-found page, with a way home", async ({ page }) => {
  await page.goto("/no-such-page-for-the-e2e-check", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(page.getByRole("heading", { level: 1, name: en("notFound.title") })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: en("notFound.backHome"), exact: true })).toHaveAttribute("href", "/");
});
