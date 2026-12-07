// An officer confirms an advocate's verification through confirm_advocate_verification (0017). Only a signed-in
// officer may, the server key cannot bypass it, the audit trigger records it, and no case status moves.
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

const CALL = `select public.confirm_advocate_verification($1, $2, $3::public.practising_status, $4::public.verification_adapter)`;

async function advocateRow(id: string) {
  const [row] = await db.as(SERVER, `select on_roll, practising_status::text, verification_source::text, verified_by_officer_id, verified_at from public.advocates where id = $1`, [id]);
  return row!;
}

async function caseStatus(id: string) {
  const [row] = await db.as(SERVER, `select status::text from public.cases where id = $1`, [id]);
  return row!.status;
}

describe('an officer confirms a verification (0017)', () => {
  it('a signed-in officer confirms: the three columns and the officer and time are written', async () => {
    const id = world.advocates.x;
    await db.as(OFFICER, CALL, [id, true, 'active', 'mock']);
    const row = await advocateRow(id);
    expect(row).toMatchObject({ on_roll: true, practising_status: 'active', verification_source: 'mock' });
    expect(row.verified_by_officer_id).toBe(USERS.officer);
    expect(row.verified_at).not.toBeNull();
  });

  it('the audit trigger records the update with the officer as the actor', async () => {
    const id = world.advocates.y;
    await db.as(OFFICER, CALL, [id, false, 'inactive', 'mock']);
    const rows = await db.as<{ n: number }>(SERVER, `select count(*)::int as n from public.audit_log where entity = 'advocates' and entity_id = $1 and action = 'update' and actor_id = $2`, [id, USERS.officer]);
    expect(rows[0]!.n).toBeGreaterThanOrEqual(1);
  });

  it('no case status moves when a verification is confirmed', async () => {
    const before = await caseStatus(world.cases.a1);
    await db.as(OFFICER, CALL, [world.advocates.x, true, 'active', 'mock']);
    expect(await caseStatus(world.cases.a1)).toBe(before);
  });

  it('an advocate, a complainant and the server key are each refused, and nothing changes', async () => {
    const id = world.advocates.x;
    const before = await advocateRow(id);
    // The grant refuses a caller with no execute right before the function runs ("permission denied"); the
    // function itself refuses a signed-in non-officer ("named_officer_only"). Either way the row does not change.
    for (const caller of [ADVOCATE, COMPLAINANT, SERVER]) {
      expect(await errorOf(db.tryAs(caller, CALL, [id, false, 'inactive', 'lsk_manual']))).toMatch(/named_officer_only|permission denied/);
    }
    expect(await advocateRow(id)).toEqual(before);
  });

  it('an advocate that does not exist is refused', async () => {
    expect(await errorOf(db.tryAs(OFFICER, CALL, ['00000000-0000-0000-0000-000000000000', true, 'active', 'mock']))).toContain('advocate_not_found');
  });
});
