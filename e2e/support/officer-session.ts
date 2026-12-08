// Signs an officer in through the staff sign-in page. Reads strings from en.json through support/strings. Nothing
// here prints a value. The sign-in action either redirects to the page the person asked for (signed in) or back to
// the sign-in page with ?error=<code> (refused). The helper waits for one of those, so the next step never runs
// before the session cookie is set.
import type { Page } from "@playwright/test";
import { en } from "./strings";

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/staff/sign-in");
  await page.getByLabel(en("staff.email")).fill(email);
  await page.getByLabel(en("staff.password")).fill(password);
  await page.getByRole("button", { name: en("staff.submit") }).click();
  await page.waitForURL(
    (url) => !url.pathname.startsWith("/staff/sign-in") || url.searchParams.has("error"),
    { timeout: 30_000 },
  );
  const error = new URL(page.url()).searchParams.get("error");
  if (error) {
    throw new Error(`Staff sign-in was refused (code ${error}). Check the officer login in web/.env.local (see e2e/README.md).`);
  }
  // The page the sign-in lands on may still be loading; a goto started now can be aborted by it (ERR_ABORTED).
  await page.waitForLoadState("load");
}
