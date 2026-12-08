// An officer confirms an advocate's verification through confirm_advocate_verification (0017). One call writes the
// advocate's result and the verification record in one transaction. Only a signed-in officer may, the server key
// cannot bypass it, the audit trigger records it, and no case status moves.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const ADVOCATE = signedIn(USERS.advocateX);
const COMPLAINANT = signedIn(USERS.complainantA);

const CALL = `select public.confirm_advocate_verification($1, $2, $3, $4::public.practising_status, $5::public.verification_adapter,
  $6::jsonb, $7::public.verification_adapter, $8::jsonb, $9::jsonb)`;

const QUERY = '{"name": "Synthetic Advocate"}';
const RESULT = '{"outcome": "match"}';

/** One confirmation, with the record fields the app sends. */
function args(advocateId: string | null, overrides: Partial<{ onRoll: boolean; status: string; query: string | null; caseId: string }> = {}) {
  return [
    overrides.caseId ?? world.cases.a1, advocateId, overrides.onRoll ?? true, overrides.status ?? 'active', 'mock',
    overrides.query === undefined ? QUERY : overrides.query, 'mock', RESULT, null,
  ];
}

async function advocateRow(id: string) {
  const [row] = await db.as(SERVER, `select on_roll, practising_status::text, verification_source::text, verified_by_officer_id, verified_at from public.advocates where id = $1`, [id]);
  return row!;
}

async function recordsFor(caseId: string) {
  return db.as<{ advocate_id: string | null; officer_confirmed: boolean; confirmed_by: string; result: unknown }>(SERVER,
    `select advocate_id, officer_confirmed, confirmed_by, result from public.verification_records where case_id = $1 order by created_at`, [caseId]);
}

async function caseStatus(id: string) {
  const [row] = await db.as(SERVER, `select status::text from public.cases where id = $1`, [id]);
  return row!.status;
}

describe('an officer confirms a verification (0017)', () => {
  it('a signed-in officer confirms: the advocate columns and a record with the officer named are written', async () => {
    const id = world.advocates.x;
    await db.as(OFFICER, CALL, args(id));
    const row = await advocateRow(id);
    expect(row).toMatchObject({ on_roll: true, practising_status: 'active', verification_source: 'mock' });
    expect(row.verified_by_officer_id).toBe(USERS.officer);
    expect(row.verified_at).not.toBeNull();
    const records = await recordsFor(world.cases.a1);
    expect(records.at(-1)).toMatchObject({ advocate_id: id, officer_confirmed: true, confirmed_by: USERS.officer });
  });

  it('none of these: no advocate is changed, but the officer\'s check is still recorded with no advocate', async () => {
    const before = await recordsFor(world.cases.b1);
    await db.as(OFFICER, CALL, args(null, { status: 'inactive', caseId: world.cases.b1 }));
    const after = await recordsFor(world.cases.b1);
    expect(after.length).toBe(before.length + 1);
    expect(after.at(-1)).toMatchObject({ advocate_id: null, officer_confirmed: true, confirmed_by: USERS.officer });
  });

  it('a bad record rolls back the advocate update: the advocate row does not say confirmed', async () => {
    const id = world.advocates.y;
    const before = await advocateRow(id);
    expect(await errorOf(db.tryAs(OFFICER, CALL, args(id, { onRoll: false, status: 'inactive', query: null })))).toContain('null value');
    expect(await advocateRow(id)).toEqual(before);
  });

  it('the audit trigger records the update with the officer as the actor', async () => {
    const id = world.advocates.y;
    await db.as(OFFICER, CALL, args(id, { onRoll: false, status: 'inactive' }));
    const rows = await db.as<{ n: number }>(SERVER, `select count(*)::int as n from public.audit_log where entity = 'advocates' and entity_id = $1 and action = 'update' and actor_id = $2`, [id, USERS.officer]);
    expect(rows[0]!.n).toBeGreaterThanOrEqual(1);
  });

  it('no case status moves when a verification is confirmed', async () => {
    const before = await caseStatus(world.cases.a1);
    await db.as(OFFICER, CALL, args(world.advocates.x));
    expect(await caseStatus(world.cases.a1)).toBe(before);
  });

  it('an advocate, a complainant and the server key are each refused, and nothing changes', async () => {
    const id = world.advocates.x;
    const before = await advocateRow(id);
    const recordsBefore = (await recordsFor(world.cases.a1)).length;
    // The grant refuses a caller with no execute right before the function runs ("permission denied"); the
    // function itself refuses a signed-in non-officer ("named_officer_only"). Either way nothing is written.
    for (const caller of [ADVOCATE, COMPLAINANT, SERVER]) {
      expect(await errorOf(db.tryAs(caller, CALL, args(id, { onRoll: false, status: 'inactive' })))).toMatch(/named_officer_only|permission denied/);
    }
    expect(await advocateRow(id)).toEqual(before);
    expect((await recordsFor(world.cases.a1)).length).toBe(recordsBefore);
  });

  it('an advocate that does not exist is refused, and no record is written', async () => {
    const recordsBefore = (await recordsFor(world.cases.a1)).length;
    expect(await errorOf(db.tryAs(OFFICER, CALL, args('00000000-0000-0000-0000-000000000000')))).toContain('advocate_not_found');
    expect((await recordsFor(world.cases.a1)).length).toBe(recordsBefore);
  });
});
