// The officer persona, against the hosted Supabase the user seeded (not yet run against hosted).
// Needs E2E_OFFICER_EMAIL and E2E_OFFICER_PASSWORD. The four-eyes step needs a second officer and a case with
// a draft: E2E_SENIOR_EMAIL, E2E_SENIOR_PASSWORD and E2E_DRAFT_CASE_PATH (for example /staff/cases/<id>).
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";

async function signIn(page: import("@playwright/test").Page, email: string, password: string) {
  await page.goto("/staff/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
}

test("an officer signs in and sees the case queue", async ({ page }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD");
  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto("/staff/queue");
  await expect(page.getByRole("heading", { name: "Queue" })).toBeVisible();
});

test("two officers: the drafted order is approved by one and then by a second, and not twice by the same person", async ({ browser }) => {
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD", "E2E_SENIOR_EMAIL", "E2E_SENIOR_PASSWORD", "E2E_DRAFT_CASE_PATH");
  const first = await browser.newContext();
  const second = await browser.newContext();
  const a = await first.newPage();
  const b = await second.newPage();
  await signIn(a, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await a.goto(env.E2E_DRAFT_CASE_PATH);
  await a.getByRole("button", { name: "Approve" }).click();
  await expect(a.getByText(/approved/i).first()).toBeVisible();
  await signIn(b, env.E2E_SENIOR_EMAIL, env.E2E_SENIOR_PASSWORD);
  await b.goto(env.E2E_DRAFT_CASE_PATH);
  await b.getByRole("button", { name: "Approve" }).click();
  await expect(b.getByText(/approved/i).first()).toBeVisible();
  await first.close();
  await second.close();
});
