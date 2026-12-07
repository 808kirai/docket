// The evidence panel on the officer's case page (PR #80, on main): what the complaint still needs. It shows either
// the "nothing missing" line or one "Missing: ..." line per item. Read-only: this spec changes nothing in the demo.
import { expect, test } from "@playwright/test";
import { requireEnv, requireFixture } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

test("the case page lists the evidence the complaint still needs", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  const casePath = requireFixture("draftCasePath", "DASHBOARD_DATA=1 make seed");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(casePath);

  await expect(page.getByRole("heading", { name: en("officer.evidence.title"), exact: true })).toBeVisible();
  const nothingMissing = page.getByText(en("officer.evidence.none"), { exact: true });
  const missingLine = page.getByText(new RegExp(`^${en("checklist.missing")}: `)).first();
  await expect(nothingMissing.or(missingLine)).toBeVisible();
});
