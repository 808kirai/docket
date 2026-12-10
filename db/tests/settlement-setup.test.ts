// The officer's "Settlement agreed" save (web/lib/ihadr/settlement-save.ts): row-level security on the rows it writes,
// and the one move it makes (ihadr → settlement_tracking through transition_case). Only an officer may write them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { become, errorOf, signedIn, startDb, type Caller, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

async function asCaller<T>(caller: Caller, work: () => Promise<T>): Promise<T> {
  await become(db, caller);
  try {
    return await work();
  } finally {
    await db.run('reset role').catch(() => undefined);
  }
}

/** Puts a case in a given status as the database's own move would (the fixture's helper pattern, ihadr.test.ts). */
async function setStatus(caseId: string, status: string) {
  await db.query(`select set_config('app.moving_case', $1, true)`, [caseId]);
  await db.query('update public.cases set status = $2::public.case_status, assigned_officer_id = $3 where id = $1',
    [caseId, status, USERS.officer]);
  await db.query(`select set_config('app.moving_case', '', true)`);
}

const insertSettlement = (caseId: string) => db.query<{ id: string }>(
  `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'Paid in instalments.', 4500000, now()) returning id`,
  [caseId]);

describe('the officer writes the agreed settlement', () => {
  it('an officer can save the settlement and its instalments', async () => {
    await db.undo(async () => {
      const [settlement] = await asCaller(signedIn(USERS.officer), () => insertSettlement(world.cases.a1));
      await asCaller(signedIn(USERS.officer), () => db.query(
        `insert into public.instalments (settlement_id, due_at, amount_cents) values ($1, '2026-12-14T21:00:00Z', 1500000), ($1, '2027-01-14T21:00:00Z', 1500000)`,
        [settlement!.id]));
      expect(await db.query<{ n: string }>('select count(*)::text as n from public.instalments where settlement_id = $1', [settlement!.id]))
        .toEqual([{ n: '2' }]);
    });
  });

  it('a complainant cannot save a settlement', async () => {
    await db.undo(async () => {
      expect(await errorOf(asCaller(signedIn(USERS.complainantA), () => insertSettlement(world.cases.a1)))).toMatch(/row-level security|42501/);
    });
  });

  it('an advocate cannot save a settlement', async () => {
    await db.undo(async () => {
      expect(await errorOf(asCaller(signedIn(USERS.advocateX), () => insertSettlement(world.cases.a1)))).toMatch(/row-level security|42501/);
    });
  });

  it('an officer cannot mark an instalment paid when saving it (paid_at is confirmed later, by the payment step)', async () => {
    await db.undo(async () => {
      const [settlement] = await asCaller(signedIn(USERS.officer), () => insertSettlement(world.cases.a1));
      const [row] = await asCaller(signedIn(USERS.officer), () => db.query<{ paid_at: string | null }>(
        `insert into public.instalments (settlement_id, due_at, amount_cents) values ($1, '2026-12-14T21:00:00Z', 1500000) returning paid_at`,
        [settlement!.id]));
      expect(row!.paid_at).toBeNull();
    });
  });
});

describe('the move to settlement_tracking', () => {
  it('an officer moves an ihadr case to settlement_tracking, with no route or reason', async () => {
    await db.undo(async () => {
      await setStatus(world.cases.a1, 'ihadr');
      const status = await asCaller(signedIn(USERS.officer), () => db.query<{ s: string }>(
        `select public.transition_case($1, 'settlement_tracking', null, null, null) as s`, [world.cases.a1]));
      expect(status).toEqual([{ s: 'settlement_tracking' }]);
    });
  });

  it('the move is refused from any status other than ihadr', async () => {
    await db.undo(async () => {
      await setStatus(world.cases.a1, 'awaiting_advocate');
      expect(await errorOf(asCaller(signedIn(USERS.officer), () => db.query(
        `select public.transition_case($1, 'settlement_tracking', null, null, null)`, [world.cases.a1])))).not.toBe('');
    });
  });
});
