// The seed gives every demo case a complaint text, in the place the officer's suggestion request reads it from.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inTransaction } from '../lib/db';
import { ADVOCATES, PEOPLE } from '../seed/data';
import { DEFAULT_DEMO_DATE } from '../seed/demo-date';
import { rebuildDemo } from '../seed/rebuild';
import { signedIn, startEmptyDb, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => {
  // The seed builds an empty database; the demo people must exist as logins first.
  db = await startEmptyDb();
  for (const person of Object.values(PEOPLE)) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [person.id, person.email]);
  }
  await inTransaction(db, () => rebuildDemo(db, DEFAULT_DEMO_DATE, { dashboard: true }));
});
afterAll(() => db.close());

describe('the seeded complaint text', () => {
  it('is on every case', async () => {
    expect(await db.query(
      `select c.file_ref from public.cases c left join public.help_forms h on h.case_id = c.id
        where coalesce(trim(h.form ->> 's22_complaint'), '') = ''`)).toEqual([]);
  });

  it('an officer reads it for Brian\'s case, which also has the respondent type a suggestion needs', async () => {
    const [brian] = await db.query<{ id: string; respondent_type: string }>(
      'select id, respondent_type from public.cases where advocate_id = $1 and file_ref = $2',
      [ADVOCATES.kielelezo.id, 'ACC/2026/000001']);
    expect(brian!.respondent_type).toBe('advocate');
    const rows = await db.as<{ complaint: string }>(signedIn(PEOPLE.achieng.id),
      `select form ->> 's22_complaint' as complaint from public.help_forms where case_id = $1`, [brian!.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.complaint).toContain('deposit');
  });
});
