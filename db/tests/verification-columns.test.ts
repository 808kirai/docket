// The columns the advocate verification panel reads on a case page, as the officer. Like case-columns.test.ts, a
// column without a grant makes the whole read fail, and the panel then goes missing without a visible error.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { ANON, errorOf, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

// The select lists in web/lib/officer/verify.ts loadVerificationTarget, written as SQL.
const CASE_COLUMNS = 'advocate_id, respondent_type, respondent_linked_to_firm';
const ADVOCATE_COLUMNS = 'id, full_name, admission_no, on_roll, practising_status, verification_source, verified_at';

describe('the verification panel can read its case and advocate as the officer', () => {
  it('the case columns read for a case that has an advocate', async () => {
    const rows = await db.as(signedIn(USERS.officer), `select ${CASE_COLUMNS} from public.cases where id = '${world.cases.a1}' limit 1`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.advocate_id).not.toBeNull();
  });

  it('the advocate columns read for that advocate', async () => {
    const [caseRow] = await db.as<{ advocate_id: string }>(signedIn(USERS.officer), `select advocate_id from public.cases where id = '${world.cases.a1}'`);
    const rows = await db.as(signedIn(USERS.officer), `select ${ADVOCATE_COLUMNS} from public.advocates where id = '${caseRow!.advocate_id}' limit 1`);
    expect(rows).toHaveLength(1);
  });

  it('a senior officer reads the same columns', async () => {
    await expect(db.as(signedIn(USERS.senior), `select ${CASE_COLUMNS} from public.cases limit 1`)).resolves.toBeDefined();
    await expect(db.as(signedIn(USERS.senior), `select ${ADVOCATE_COLUMNS} from public.advocates limit 1`)).resolves.toBeDefined();
  });

  it('anon reads neither', async () => {
    expect(await errorOf(db.as(ANON, `select ${CASE_COLUMNS} from public.cases limit 1`))).toContain('permission denied');
    expect(await errorOf(db.as(ANON, `select ${ADVOCATE_COLUMNS} from public.advocates limit 1`))).toContain('permission denied');
  });
});
