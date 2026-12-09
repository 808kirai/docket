// The dashboard seed, run the way dashboard.test.ts runs it, then read back from the database: every suggestion the
// seed stored is in a shape the case panel reads. A regression to an empty output ('{}') fails here.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readableRoute, visibleSuggestions } from '../../web/lib/officer/suggestions';
import { ROUTES } from '../../web/lib/rules/constants';
import { inTransaction } from '../lib/db';
import { PEOPLE } from '../seed/data';
import { addDashboardData } from '../seed/dashboard';
import { DEFAULT_DEMO_DATE } from '../seed/demo-date';
import { startDb, type TestDb } from './harness';

let db: TestDb;

beforeAll(async () => {
  db = await startDb();
  await inTransaction(db, async () => {
    for (const person of Object.values(PEOPLE)) {
      await db.query('insert into auth.users (id, email) values ($1, $2)', [person.id, person.email]);
      await db.query('insert into public.users (id, role, full_name, preferred_language) values ($1, $2, $3, $4)',
        [person.id, person.role, person.fullName, person.language]);
    }
    await addDashboardData(db, DEFAULT_DEMO_DATE);
  });
}, 120_000);
afterAll(() => db.close());

describe('the suggestions the dashboard seed stores', () => {
  it('are stored, one or more for the cases that have decisions', async () => {
    const [row] = await db.query<{ n: number }>("select count(*)::int as n from public.ai_suggestions where model = 'seed-model'");
    expect(row!.n).toBeGreaterThan(0);
  });

  it('each one has an output the case panel reads as a route, and it is shown, not discarded', async () => {
    const rows = await db.query<{ output_json: unknown }>("select output_json from public.ai_suggestions where model = 'seed-model'");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const output = typeof row.output_json === 'string' ? JSON.parse(row.output_json) : row.output_json;
      expect(readableRoute(output, ROUTES), JSON.stringify(output)).not.toBeNull();
      expect(visibleSuggestions([{ output }])).toHaveLength(1);
    }
  });
});
