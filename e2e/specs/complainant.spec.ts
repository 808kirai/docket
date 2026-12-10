// The complainant persona: the intake pages. The save writes one complaint to the hosted demo database, so run
// DASHBOARD_DATA=1 make seed again afterwards (e2e/README.md). The save needs INTAKE_ID_KEY in web/.env.local.
import { expect, test } from "@playwright/test";
import { en } from "../support/strings";

test("a complainant opens the intake and sees the assistant section", async ({ page }) => {
  await page.goto("/intake");
  await expect(page.getByRole("heading", { name: en("intake.chatHeading") })).toBeVisible();
});

// Invented answers for the synthetic complainant. Every required question on the intake is answered (as in
// odhiambo.spec.ts, which files against a magistrate; this one files against an advocate).
const TEXT_ANSWERS: Record<string, string> = {
  s1_1a_surname: "Wanjiru",
  s1_1c_id_number: "00000001",
  s8_advocate_surname: "Synthetic Advocate",
  s15a_legal_work: "Synthetic legal work asked for in the e2e test.",
  s22_complaint: "Synthetic test complaint about fees held by an advocate. Invented for the e2e test.",
};

test("a complainant saves the complaint and gets a file reference", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/intake");
  await page.getByLabel(en("intake.field.app_respondent_type")).selectOption("advocate");
  for (const [id, value] of Object.entries(TEXT_ANSWERS)) {
    await page.locator(`#q-${id}`).fill(value);
  }
  await page.getByLabel(en("intake.field.s9_relationship")).selectOption("client");
  await page.getByLabel(en("intake.field.s11i_court_case_for_fees")).selectOption("no");
  await page.getByRole("group", { name: en("intake.field.s6_on_behalf") }).getByRole("button", { name: en("intake.no") }).click();
  await page.getByRole("group", { name: en("intake.field.s11h_paid_any_fee") }).getByRole("button", { name: en("intake.no") }).click();
  await page.getByRole("group", { name: en("intake.field.app_civil_suit_filed") }).getByRole("button", { name: en("intake.no") }).click();
  await page.locator("#q-app_events_date").fill("2026-11-01");
  // Everything is filled in before the read-back is confirmed: a change after confirming clears the confirmation.
  await page.getByRole("checkbox", { name: en("intake.consentLabel") }).check();
  await page.getByRole("checkbox", { name: en("intake.declarationLabel") }).check();
  await page.locator("#decl-date").fill("2026-12-08");
  await page.getByRole("button", { name: en("intake.confirmButton") }).click();
  await page.getByRole("button", { name: en("intake.saveButton") }).click();

  // R01: every submission gets a file reference, in the format ACC/YYYY/NNNNNN.
  await expect(page.getByRole("heading", { name: en("intake.savedHeading") })).toBeVisible();
  const fileRef = (await page.locator("dd.font-mono").first().innerText()).trim();
  expect(fileRef).toMatch(/^ACC\/\d{4}\/\d{6}$/);
});
