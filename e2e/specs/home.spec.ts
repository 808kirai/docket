// The public home page, in English and Kiswahili. Runs with no database: the page is static text.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const messages = (lang: "en" | "sw"): Record<string, string> =>
  JSON.parse(readFileSync(join(__dirname, "..", "..", "web", "lib", "i18n", `${lang}.json`), "utf8"));

test("the English home page shows its title and the five steps", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: messages("en")["home.title"] })).toBeVisible();
  await expect(page.getByRole("heading", { name: messages("en")["home.stepsTitle"] })).toBeVisible();
  await expect(page.locator("ol li")).toHaveCount(5);
  expect(errors).toEqual([]);
});

test("the Kiswahili home page is at /sw and shows the Kiswahili title", async ({ page }) => {
  await page.goto("/sw");
  await expect(page.getByRole("heading", { level: 1, name: messages("sw")["home.title"] })).toBeVisible();
  await expect(page.locator('div[lang="sw"]')).toHaveCount(1);
});

// Found by this suite: /sw sets lang="sw" on its wrapper div, but <html> stays lang="en". Screen readers read the
// page by the <html> language, so this is a real bug, not a test problem. Marked fixme until the page sets it on <html>.
// Fixme until #77 (per-language root layouts) is merged; it fails on main.
test.fixme("the Kiswahili home page sets lang=sw on <html> (bug: it is set on a div only)", async ({ page }) => {
  await page.goto("/sw");
  await expect(page.locator("html")).toHaveAttribute("lang", "sw");
});
