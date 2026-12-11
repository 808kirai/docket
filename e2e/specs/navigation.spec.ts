// The way round the site, by clicking only. Each spec starts at a home page and reaches the next page through a link on
// the page it is on, so a page with no way on fails here. The one page load per language is the start. The staff part
// signs in with the officer login from web/.env.local (skipped, with the reason, when it is not set).
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";
import { en, sw } from "../support/strings";

test("English: home, complaint form, tracker, staff sign-in, sign in, queue, a case, and back to the queue", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: en("home.title") })).toBeVisible({ timeout: 60_000 });

  await page.getByRole("link", { name: en("home.action.complaint"), exact: true }).click();
  await expect(page).toHaveURL(/\/intake$/);
  await expect(page.getByRole("heading", { name: en("intake.chatHeading") })).toBeVisible();
  await page.getByRole("link", { name: en("app.shortName"), exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("link", { name: en("home.action.track"), exact: true }).click();
  await expect(page).toHaveURL(/\/track$/);
  await expect(page.getByRole("heading", { level: 1, name: en("track.title") })).toBeVisible();
  await page.getByRole("link", { name: en("app.shortName"), exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("link", { name: en("nav.staffSignIn"), exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/sign-in/);
  await page.getByLabel(en("staff.email")).fill(env.E2E_OFFICER_EMAIL);
  await page.getByLabel(en("staff.password")).fill(env.E2E_OFFICER_PASSWORD);
  await page.getByRole("button", { name: en("staff.submit") }).click();
  // Sign-in lands on the staff home, which links to the queue (the officer's first link).
  await expect(page.getByRole("heading", { name: en("staff.home.title"), exact: true })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("link", { name: en("staff.nav.queue"), exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/queue$/);
  await expect(page.getByRole("heading", { name: en("officer.queue.title") })).toBeVisible();

  await page.getByRole("link", { name: /ACC\/\d{4}\/\d{6}/ }).first().click();
  await expect(page).toHaveURL(/\/staff\/cases\//);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ACC/");

  await page.getByRole("link", { name: en("officer.case.backToQueue"), exact: true }).click();
  await expect(page).toHaveURL(/\/staff\/queue$/);
  await expect(page.getByRole("heading", { name: en("officer.queue.title") })).toBeVisible();
});

// Kiswahili: the same pages under /sw. The links are found by their paths, so the test needs no Kiswahili strings.
test("Kiswahili: home, complaint form, tracker, staff sign-in, and home again, all by clicking", async ({ page }) => {
  await page.goto("/sw");
  await expect(page.locator("html")).toHaveAttribute("lang", "sw", { timeout: 60_000 });

  await page.locator('a[href="/sw/intake"]').first().click();
  await expect(page).toHaveURL(/\/sw\/intake$/);
  await page.locator('a[href="/sw"]').first().click();
  await expect(page).toHaveURL(/\/sw$/);

  await page.locator('a[href="/sw/track"]').first().click();
  await expect(page).toHaveURL(/\/sw\/track$/);
  await page.locator('a[href="/sw"]').first().click();
  await expect(page).toHaveURL(/\/sw$/);

  await page.locator('a[href="/sw/staff/sign-in"]').first().click();
  await expect(page).toHaveURL(/\/sw\/staff\/sign-in/);
  await expect(page.getByLabel(sw("staff.email"))).toBeVisible();
});
