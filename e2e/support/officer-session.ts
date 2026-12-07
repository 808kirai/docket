// Signs an officer in through the staff sign-in page, the same way the officer spec does. Reads strings from
// en.json through support/strings. Nothing here prints a value.
import type { Page } from "@playwright/test";
import { en } from "./strings";

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/staff/sign-in");
  await page.getByLabel(en("staff.email")).fill(email);
  await page.getByLabel(en("staff.password")).fill(password);
  await page.getByRole("button", { name: en("staff.submit") }).click();
}
