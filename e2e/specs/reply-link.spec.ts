// The officer makes the advocate's reply link on the case page, copies it, and the link opens the reply page.
// The case is one awaiting the advocate's answer in the database this test runs against (the hosted demo, or a local
// Supabase): another case if there is one, else Brian's, which a plain `make seed` leaves awaiting. If there is no
// such case, the test is skipped with the reason. It sets nothing up itself; prepare.setup.ts is not used.
import { expect, test } from "@playwright/test";
import { requireEnv } from "./env";
import { en } from "../support/strings";
import { signIn } from "../support/officer-session";
import { createRest } from "../../web/lib/advocate-link/rest";

const BRIAN_REF = "ACC/2026/000001";

test("the officer makes the advocate's reply link, and the link opens the reply page", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const env = requireEnv("E2E_OFFICER_EMAIL", "E2E_OFFICER_PASSWORD", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");

  const rest = createRest({ url: env.NEXT_PUBLIC_SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY });
  // Another awaiting case first (it does not move when brian.spec.ts runs), then Brian's, which a plain seed leaves awaiting.
  const [other] = await rest.select("cases", "select=id&status=eq.awaiting_advocate&advocate_id=not.is.null&file_ref=neq." + BRIAN_REF + "&limit=1");
  const [brian] = await rest.select("cases", "select=id&status=eq.awaiting_advocate&advocate_id=not.is.null&file_ref=eq." + BRIAN_REF + "&limit=1");
  const target = other ?? brian;
  test.skip(!target, "No case is awaiting an advocate's reply in this database. Run `make seed` (or `DASHBOARD_DATA=1 make seed`) first.");

  await signIn(page, env.E2E_OFFICER_EMAIL, env.E2E_OFFICER_PASSWORD);
  await page.goto(`/staff/cases/${String(target!.id)}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  const makeLink = page.getByRole("button", { name: en("officer.replyLink.button"), exact: true });
  await expect(makeLink).toBeVisible({ timeout: 60_000 });
  await makeLink.click();

  // The link is shown once, in a read-only field. The officer copies it from there.
  const shown = page.getByLabel(en("officer.replyLink.url_label"), { exact: true });
  await expect(shown).toHaveValue(/\/respond\//, { timeout: 30_000 });
  const link = await shown.inputValue();

  // The advocate's browser, with no staff session, opens the link and sees the reply form.
  const advocate = await browser.newContext();
  const reply = await advocate.newPage();
  await reply.goto(link, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await expect(reply.getByRole("button", { name: en("respond.submit") })).toBeVisible({ timeout: 60_000 });
  await advocate.close();
});
