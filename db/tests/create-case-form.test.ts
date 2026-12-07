// create_case with a Help Form record (0013): the case and its record are written in one call.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, type World } from './fixture';
import { ANON, errorOf, SERVER, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const FORM = { s1_1a_surname: 'Invented', s22_complaint: 'Invented complaint text', app_consent_given: true };

describe('create_case with a Help Form record (0013)', () => {
  it('stores the record with the case, in the same call', async () => {
    const [created] = await db.as<{ case_id: string; file_ref: string }>(SERVER,
      `select * from public.create_case($1, p_respondent_type => 'advocate', p_help_form => $2::jsonb)`,
      [world.complainants.a, JSON.stringify(FORM)]);
    const rows = await db.as<{ form: unknown; completed_at: string | null }>(SERVER,
      'select form, completed_at from public.help_forms where case_id = $1', [created!.case_id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.form).toEqual(FORM);
    expect(rows[0]!.completed_at).not.toBeNull();
  });

  it('still makes a case with no record when no form is given', async () => {
    const [created] = await db.as<{ case_id: string }>(SERVER, 'select * from public.create_case($1)', [world.complainants.a]);
    expect(await db.as(SERVER, 'select 1 from public.help_forms where case_id = $1', [created!.case_id])).toEqual([]);
  });

  it('refuses a record that is not a JSON object, and makes no case', async () => {
    await db.undo(async () => {
      const before = (await db.query<{ n: number }>('select count(*)::int as n from public.cases'))[0]!.n;
      expect(await errorOf(db.as(SERVER, 'select * from public.create_case($1, p_help_form => $2::jsonb)', [world.complainants.a, '[1,2]'])))
        .toBe('P0001 help_form_not_object');
      const after = (await db.query<{ n: number }>('select count(*)::int as n from public.cases'))[0]!.n;
      expect(after).toBe(before);
    });
  });

  it('is still callable by the server only', async () => {
    expect(await errorOf(db.as(ANON, 'select * from public.create_case($1, p_help_form => $2::jsonb)', [world.complainants.a, '{}'])))
      .toMatch(/permission denied/);
  });
});
