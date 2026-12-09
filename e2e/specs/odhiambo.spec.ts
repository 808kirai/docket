// Mr Odhiambo files a complaint against a magistrate through the public intake, and the officer sees the
// out-of-scope suggestion. He has no case in the seed; this spec creates one. The intake is public (no sign-in),
// so the complainant side needs no login. Nothing is routed: the spec opens the route form and submits nothing,
// so the case stays 'received'. It writes one case to the hosted demo; `make seed` removes it (e2e/README.md).
// Not yet run against hosted: the selectors come from reading web/components/intake-form.tsx and officer-pages.tsx.
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";

// Invented answers for the synthetic complainant. Every required question on the intake is answered.
const TEXT_ANSWERS: Record<string, string> = {
  s1_1a_surname: "Odhiambo",
  s1_1c_id_number: "00000000",
  s8_advocate_surname: "Synthetic Advocate",
  s15a_legal_work: "Synthetic legal work asked for in the e2e test.",
  s22_complaint: "Synthetic test complaint about a hearing in a magistrate's court. Invented for the e2e test.",
};

test("Mr Odhiambo files against a magistrate and the officer sees the out-of-scope suggestion", async ({ page, browser }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");

  // 1. The complainant files the complaint through the real intake.
  await page.goto("/intake");
  await page.getByLabel(en("intake.field.app_respondent_type")).selectOption("magistrate");
  for (const [id, value] of Object.entries(TEXT_ANSWERS)) {
    await page.locator(`#q-${id}`).fill(value);
  }
  await page.getByLabel(en("intake.field.s9_relationship")).selectOption("client");
  await page.getByLabel(en("intake.field.s11i_court_case_for_fees")).selectOption("no");
  await page.getByRole("group", { name: en("intake.field.s6_on_behalf") }).getByRole("button", { name: en("intake.no") }).click();
  await page.getByRole("group", { name: en("intake.field.s11h_paid_any_fee") }).getByRole("button", { name: en("intake.no") }).click();
  await page.getByRole("group", { name: en("intake.field.app_civil_suit_filed") }).getByRole("button", { name: en("intake.no") }).click();
  await page.locator("#q-app_events_date").fill("2026-11-01");
  // The consent checkbox in the read-back is the answer to app_consent_given.
  // Everything is filled in before the read-back is confirmed: a change after confirming clears the confirmation.
  await page.getByRole("checkbox", { name: en("intake.consentLabel") }).check();
  await page.getByRole("checkbox", { name: en("intake.declarationLabel") }).check();
  await page.locator("#decl-date").fill("2026-12-08");
  await page.getByRole("button", { name: en("intake.confirmButton") }).click();
  await page.getByRole("button", { name: en("intake.saveButton") }).click();

  // R01: every submission gets a file reference. Format from the seed: ACC/2026/000001.
  await expect(page.getByRole("heading", { name: en("intake.savedHeading") })).toBeVisible();
  const fileRef = (await page.locator("dd.font-mono").first().innerText()).trim();
  expect(fileRef).toMatch(/^ACC\/\d{4}\/\d{6}$/);

  // 2. The officer opens that case. Nothing is routed here: the spec only reads the page.
  const officer = await browser.newContext();
  const staff = await officer.newPage();
  await signIn(staff, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await staff.goto("/staff/queue");
  await staff.getByRole("link", { name: fileRef }).click();

  await expect(staff.getByRole("heading", { name: en("officer.screening.title") })).toBeVisible();
  await expect(staff.getByText(en("officer.screening.r14_lead"))).toBeVisible();
  await expect(staff.getByRole("listitem").filter({ hasText: "Judicial Service Commission" })).toBeVisible();
  await expect(staff.getByRole("listitem").filter({ hasText: "Office of the Judiciary Ombudsman" })).toBeVisible();

  // Still received, and the route form is offered to choose from.
  // The status line is one paragraph, "Status: Received" (the label, then the status word).
  await expect(staff.getByText(`${en("officer.case.status")}: ${en("officer.status.received")}`, { exact: true })).toBeVisible();
  await expect(staff.getByRole("heading", { name: en("officer.case.route_title") })).toBeVisible();
  await expect(staff.getByRole("button", { name: en("officer.case.route_submit") })).toBeVisible();

  await officer.close();
});
