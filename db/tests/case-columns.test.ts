// The columns the web code reads from public.cases, as the roles that read them. A column without a SELECT grant
// makes PostgREST refuse the whole select ("permission denied"), so the case page fails for every case. These tests
// fail when a column is added without a grant (0020 added the grant for screening_flags, which 0016 forgot).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { ANON, errorOf, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

/** The column list of loadCase in web/lib/officer/data.ts, written as SQL. PostgREST sends the same columns. */
const LOAD_CASE_COLUMNS = 'id, file_ref, status, civil_suit_filed, respondent_type, screening_flags';
const loadCaseSelect = (caseId: string) => `select ${LOAD_CASE_COLUMNS} from public.cases where id = '${caseId}' limit 1`;

describe('the case page can read the case row', () => {
  it.each([
    ['officer', USERS.officer], ['senior officer', USERS.senior], ['commissioner', USERS.commissioner],
  ])('a %s reads every column loadCase asks for', async (_who, id) => {
    const rows = await db.as(signedIn(id), loadCaseSelect(world.cases.a1));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveProperty('screening_flags');
  });

  it('the complainant reads their own case, screening flags included', async () => {
    const rows = await db.as(signedIn(USERS.complainantA), loadCaseSelect(world.cases.a1));
    expect(rows).toHaveLength(1);
  });

  it('another complainant sees no row (the policies decide rows), and no error', async () => {
    expect(await db.as(signedIn(USERS.complainantB), loadCaseSelect(world.cases.a1))).toEqual([]);
  });

  it('anon is refused the column with a permission error', async () => {
    expect(await errorOf(db.as(ANON, loadCaseSelect(world.cases.a1)))).toContain('permission denied');
  });
});

describe('every column the web code can read has a grant', () => {
  const granted = async (table: string, role: string) => (await db.query<{ column_name: string }>(
    `select column_name from information_schema.column_privileges
     where table_schema = 'public' and table_name = $1 and grantee = $2 and privilege_type = 'SELECT'`,
    [table, role])).map((r) => r.column_name);
  const columnsOf = async (table: string) => (await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`, [table]))
    .map((r) => r.column_name);

  it('authenticated can select every column of cases except tracking_pin_hash, which is withheld on purpose', async () => {
    const all = await columnsOf('cases');
    const readable = await granted('cases', 'authenticated');
    expect(all).toContain('tracking_pin_hash');
    expect(all.filter((c) => !readable.includes(c)).sort()).toEqual(['tracking_pin_hash']);
  });

  it('authenticated can select every column of complainants except id_number_encrypted, which is withheld on purpose', async () => {
    const all = await columnsOf('complainants');
    const readable = await granted('complainants', 'authenticated');
    expect(all).toContain('id_number_encrypted');
    expect(all.filter((c) => !readable.includes(c)).sort()).toEqual(['id_number_encrypted']);
  });

  it('anon has no column select on cases at all', async () => {
    expect(await granted('cases', 'anon')).toEqual([]);
  });
});
