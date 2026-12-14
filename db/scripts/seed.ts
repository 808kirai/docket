// make seed [DEMO_DATE=2026-12-14]: wipes the hosted demo database and rebuilds it.
// DASHBOARD_DATA=1 make seed also adds the made-up cases the Commission dashboard shows (seed/dashboard.ts).
// Only runs with DEMO_MODE=true, on an empty database or one this script made.
import { ensureLogins } from '../lib/auth-users';
import { inTransaction } from '../lib/db';
import { loadEnv, PlainError, projectOfUrl, projectOfUser, requireEnv, runScript, withHostedDb } from '../lib/hosted';
import { dbState } from '../lib/reset';
import { PEOPLE } from '../seed/data';
import { assertDemoDate, DEFAULT_DEMO_DATE } from '../seed/demo-date';
import { rebuildDemo } from '../seed/rebuild';
import { nairobiToday, pastDemoDateWarning } from '../seed/past-date';
import { ensureBucket } from '../../web/lib/storage/statements';

await runScript(async () => {
  loadEnv();
  const demoDate = process.argv[2] ?? DEFAULT_DEMO_DATE;
  assertDemoDate(demoDate);
  // A past day is not refused (CI seeds with the default): the operator is told what will not show.
  const pastWarning = pastDemoDateWarning(demoDate, nairobiToday(new Date()));
  if (pastWarning) console.warn(pastWarning);
  if (process.env.DEMO_MODE !== 'true') throw new PlainError('make seed wipes the database, so it only runs with DEMO_MODE=true.');
  const env = requireEnv('NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'DEMO_USER_PASSWORD', 'SUPABASE_DB_USER');
  const project = projectOfUser(env.SUPABASE_DB_USER);
  if (project !== null && project !== projectOfUrl(env.NEXT_PUBLIC_SUPABASE_URL)) {
    throw new PlainError('SUPABASE_DB_USER and NEXT_PUBLIC_SUPABASE_URL point at different projects.');
  }

  await withHostedDb(async (db) => {
    if ((await dbState(db)) === 'other') {
      throw new PlainError('This database has tables that make seed did not create. Nothing was changed.');
    }
    const people = Object.values(PEOPLE);
    await ensureLogins(people, env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, env.DEMO_USER_PASSWORD);
    // The private statements bucket, so the demo does not depend on the first upload (idempotent).
    await ensureBucket({ url: env.NEXT_PUBLIC_SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY });
    const { brian, dashboardCases } = await inTransaction(db, () => rebuildDemo(db, demoDate, { dashboard: process.env.DASHBOARD_DATA === '1' }));

    console.log(`Demo database rebuilt for ${demoDate}.`);
    console.log(`Logins, all with DEMO_USER_PASSWORD: ${people.map((p) => p.email).join(', ')}`);
    if (dashboardCases > 0) console.log(`Dashboard data: ${dashboardCases} more made-up cases.`);
    console.log(`Brian's case: ${brian.fileRef}, PIN ${brian.trackingPin}, answer due by ${brian.lastDayToAnswer}.`);
  });
});
