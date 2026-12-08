// The Commission dashboard (PR #87, on main): counts by status, for senior officers and the Commissioner only.
// Read-only: the spec only looks at the page and does not download the export.
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("a senior officer sees the counts by status", async ({ page }) => {
  const env = requireEnv("E2E_SENIOR_EMAIL", "E2E_SENIOR_PASSWORD");
  await signIn(page, env.E2E_SENIOR_EMAIL, env.E2E_SENIOR_PASSWORD);
  await page.goto("/staff/dashboard");

  await expect(page.getByRole("heading", { name: en("dashboard.title"), exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: en("dashboard.status"), exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: en("dashboard.count"), exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: en("dashboard.export"), exact: true })).toBeVisible();
});

test("an officer who is not senior is refused the dashboard", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto("/staff/dashboard");

  await expect(page.getByText(en("dashboard.forbidden"), { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: en("dashboard.title"), exact: true })).toHaveCount(0);
});
