// The setup project runs before the persona flows. It makes the two things they need, through the same code the
// app uses: an advocate's reply link (issueLink, as the Commission's notice would) for a case awaiting a reply, and
// the staff page of a case with a drafted order. The paths go to e2e/.state/fixtures.json (gitignored).
// Nothing is deleted here: links expire, and make seed rebuilds the demo.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { issueLink } from "../../web/lib/advocate-link/link";
import { createRest } from "../../web/lib/advocate-link/rest";
import { FIXTURES_FILE, type Fixtures } from "../support/fixtures";

const SEED_HINT = "DASHBOARD_DATA=1 make seed";

test("the demo reply link and drafted order are ready", async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.MAGIC_LINK_SECRET;
  if (!url || !serviceKey || !secret) {
    test.skip(true, "Not run: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or MAGIC_LINK_SECRET is not in web/.env.local (see e2e/README.md).");
  }

  const rest = createRest({ url: url as string, serviceKey: serviceKey as string });
  const [awaiting] = await rest.select("cases", "select=id,advocate_id&status=eq.awaiting_advocate&advocate_id=not.is.null&file_ref=neq.ACC/2026/000001&limit=1");
  if (!awaiting) throw new Error(`No case is awaiting an advocate's reply in the demo database. Run ${SEED_HINT} first.`);
  const { token } = await issueLink(rest, { secret: secret as string }, {
    caseId: String(awaiting.id),
    advocateId: String(awaiting.advocate_id),
  });

  // A case the two-officer flow can draft on: an open case with an assigned officer, in a status where the officer
  // works on the order. The test makes its draft through the create-draft control, so the case needs no draft yet.
  // (The draft form has no status gate in the app; these are the statuses the demo's dashboard cases sit in.)
  const [drafted] = await rest.select(
    "cases",
    "select=id,assigned_officer_id&status=in.(investigation,ledger_review,order_drafted)&assigned_officer_id=not.is.null&order=created_at.asc&limit=1",
  );
  if (!drafted) {
    throw new Error(`No open case with an assigned officer in the demo database to draft on. Run ${SEED_HINT} first.`);
  }

  // The generic reply link never picks Brian's case (ACC/2026/000001). Brian's own reply link and staff page are made
  // only while his case is still awaiting the advocate. After one full run his case has moved on (the Brian flow), so
  // they are left unset here and the Brian spec skips with the reseed hint (requireFixture). Nothing else depends on them.
  const [brian] = await rest.select("cases", "select=id,advocate_id&file_ref=eq.ACC/2026/000001&status=eq.awaiting_advocate&limit=1");
  const brianLink = brian
    ? await issueLink(rest, { secret: secret as string }, { caseId: String(brian.id), advocateId: String(brian.advocate_id) })
    : null;

  const fixtures: Fixtures = {
    ...(brian && brianLink
      ? {
          brianRespondPath: `/respond/${encodeURIComponent(brianLink.token)}`,
          brianCasePath: `/staff/cases/${String(brian.id)}`,
        }
      : {}),
    respondPath: `/respond/${encodeURIComponent(token)}`,
    draftCasePath: `/staff/cases/${String(drafted.id)}`,
    verifyCasePath: `/staff/cases/${String(awaiting.id)}`,
  };
  mkdirSync(path.dirname(FIXTURES_FILE), { recursive: true });
  writeFileSync(FIXTURES_FILE, JSON.stringify(fixtures, null, 2));
});
