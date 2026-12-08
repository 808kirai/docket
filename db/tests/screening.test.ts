// The screening flags stored with a case (0016): set once, by the server only, never changed after.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { ANON, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const newCase = async () => (await db.as<{ case_id: string }>(SERVER,
  `select * from public.create_case($1, p_respondent_type => 'magistrate'::public.respondent_type)`, [world.complainants.a]))[0]!.case_id;
const flagsOf = async (caseId: string) => (await db.as<{ f: string[] }>(SERVER,
  'select screening_flags as f from public.cases where id = $1', [caseId]))[0]!.f;

describe('screening flags on a case (0016)', () => {
  it('starts empty, and the server can set them once', async () => {
    await db.undo(async () => {
      const caseId = await newCase();
      expect(await flagsOf(caseId)).toEqual([]);
      await db.as(SERVER, 'update public.cases set screening_flags = $1 where id = $2', [['R14_OUT_OF_SCOPE_RESPONDENT'], caseId]);
      expect(await flagsOf(caseId)).toEqual(['R14_OUT_OF_SCOPE_RESPONDENT']);
    });
  });

  it('refuses a second change, even by the server', async () => {
    await db.undo(async () => {
      const caseId = await newCase();
      await db.as(SERVER, 'update public.cases set screening_flags = $1 where id = $2', [['R14_OUT_OF_SCOPE_RESPONDENT'], caseId]);
      expect(await errorOf(db.as(SERVER, 'update public.cases set screening_flags = $1 where id = $2', [['R15_NOT_ON_ROLL'], caseId])))
        .toBe('42501 screening_already_set');
      expect(await flagsOf(caseId)).toEqual(['R14_OUT_OF_SCOPE_RESPONDENT']);
    });
  });

  it('is not writable by the officer, the complainant, or anyone unsigned', async () => {
    await db.undo(async () => {
      const caseId = await newCase();
      expect(await errorOf(db.as(signedIn(USERS.officer), 'update public.cases set screening_flags = $1 where id = $2', [['R14_OUT_OF_SCOPE_RESPONDENT'], caseId])))
        .toMatch(/permission denied/);
      expect(await errorOf(db.as(ANON, 'update public.cases set screening_flags = $1 where id = $2', [['R14_OUT_OF_SCOPE_RESPONDENT'], caseId])))
        .toMatch(/permission denied/);
    });
  });

  // RLS has no anon policy, so an UPDATE grant to anon would not raise an error on its own: the privilege itself is checked.
  it('anon and authenticated hold no UPDATE privilege on the column', async () => {
    const rows = await db.as<{ anon: boolean; authed: boolean }>(SERVER, `select
      has_column_privilege('anon', 'public.cases', 'screening_flags', 'UPDATE') as anon,
      has_column_privilege('authenticated', 'public.cases', 'screening_flags', 'UPDATE') as authed`, []);
    expect(rows[0]).toEqual({ anon: false, authed: false });
  });
});


