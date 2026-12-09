// The statement upload on the officer's case page (#85, on main). Read-only here: the spec checks the section and
// its fields are on the page and changes nothing. A real upload would write a statement to the hosted demo, so it is
// not run by this spec. The file input is required in the form, so an empty submit never reaches the server.
import { expect, test } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("the officer's case page has the statement upload with its kind, file and password fields", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);

  await expect(page.getByRole("heading", { name: en("officer.upload.title"), exact: true })).toBeVisible();
  await expect(page.getByLabel(en("officer.upload.kind"))).toHaveValue("bank");
  await expect(page.getByLabel(en("officer.upload.file"))).toHaveAttribute("accept", "application/pdf");
  await expect(page.getByLabel(en("officer.upload.password"))).toHaveAttribute("type", "password");
  await expect(page.getByRole("button", { name: en("officer.upload.submit") })).toBeVisible();
});
