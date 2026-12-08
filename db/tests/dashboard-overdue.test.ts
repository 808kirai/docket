// The overdue deadlines, counted by kind as cases (0018, dashboard_overdue). A case with two overdue deadlines
// of one kind is counted once. Staff can read it; a signed-in complainant gets no rows; anon is refused.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, USERS, type World } from './fixture';
import { ANON, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const STAFF = signedIn(USERS.officer);
const COMPLAINANT = signedIn(USERS.complainantA);

// A deadline row as the timers write it: the minimum the table needs for the kind.
async function addDeadline(caseId: string, kind: string, status: string): Promise<void> {
  await db.as(SERVER,
    `insert into public.deadlines (case_id, kind, due_at, status, working_days, starts_on, last_day)
     values ($1, $2::public.deadline_kind,
       case when $2 = 'advocate_response' then (current_date::timestamp at time zone 'Africa/Nairobi') else now() - interval '1 day' end,
       $3::public.deadline_status,
       case when $2 = 'advocate_response' then 14 end,
       case when $2 = 'advocate_response' then current_date - 20 end,
       case when $2 = 'advocate_response' then current_date - 1 end)`,
    [caseId, kind, status]);
}

describe('dashboard_overdue (0018)', () => {
  it('counts the cases with an overdue deadline, by kind, and only those', async () => {
    await db.undo(async () => {
      await addDeadline(world.cases.a1, 'advocate_response', 'overdue');
      await addDeadline(world.cases.b1, 'advocate_response', 'overdue');
      await addDeadline(world.cases.b1, 'fee_note_6d', 'overdue');
      await addDeadline(world.cases.b2, 'fee_note_6d', 'open');
      const rows = await db.as<{ kind: string; case_count: number }>(STAFF, 'select kind, case_count from public.dashboard_overdue order by kind');
      expect(rows).toEqual([
        { kind: 'advocate_response', case_count: 2 },
        { kind: 'fee_note_6d', case_count: 1 },
      ]);
    });
  });

  it('counts a case once, however many overdue deadlines of that kind it has', async () => {
    await db.undo(async () => {
      // The world may already hold overdue rows; measure the change this test makes.
      const count = async () => Number((await db.as<{ n: number }>(STAFF,
        `select coalesce(sum(case_count), 0)::int as n from public.dashboard_overdue where kind = 'advocate_response'`))[0]!.n);
      // A case with no overdue answer yet, so the first row adds exactly one case.
      const caseId = world.cases.b2;
      const hasOverdue = async () => (await db.as<{ n: number }>(SERVER,
        `select count(*)::int as n from public.deadlines where case_id = $1 and kind = 'advocate_response' and status = 'overdue'`,
        [caseId]))[0]!.n > 0;
      expect(await hasOverdue()).toBe(false);
      const before = await count();
      await addDeadline(caseId, 'advocate_response', 'overdue');
      const afterFirst = await count();
      await addDeadline(caseId, 'advocate_response', 'overdue');
      const afterSecond = await count();
      expect(afterFirst - before).toBe(1);
      expect(afterSecond).toBe(afterFirst);
    });
  });

  it('an advocate sees no rows for an overdue deadline on their own case: only staff are counted', async () => {
    await db.undo(async () => {
      // Case a1 is against advocateX. The advocate can read that case's deadlines (0006), so only the staff clause keeps this out.
      await addDeadline(world.cases.a1, 'advocate_response', 'overdue');
      const ADVOCATE_X = signedIn(USERS.advocateX);
      expect(await db.as(ADVOCATE_X, 'select * from public.dashboard_overdue')).toEqual([]);
      expect((await db.as(STAFF, 'select * from public.dashboard_overdue')).length).toBeGreaterThan(0);
    });
  });

  it('is a security_invoker view, so row-level security on deadlines applies to the caller', async () => {
    const rows = await db.as<{ reloptions: string[] | null }>(SERVER,
      `select reloptions from pg_class where oid = 'public.dashboard_overdue'::regclass`);
    expect(rows[0]!.reloptions ?? []).toContain('security_invoker=true');
  });

  it('anon holds no SELECT grant on the view itself', async () => {
    const rows = await db.as<{ anon: boolean }>(SERVER,
      `select has_table_privilege('anon', 'public.dashboard_overdue', 'select') as anon`);
    expect(rows[0]!.anon).toBe(false);
  });

  it('matches a count worked out from the base table', async () => {
    await db.undo(async () => {
      await addDeadline(world.cases.a1, 'reminder', 'overdue');
      const view = await db.as<{ kind: string; case_count: number }>(STAFF, 'select kind, case_count from public.dashboard_overdue order by kind');
      const base = await db.as<{ kind: string; case_count: number }>(SERVER,
        `select kind::text as kind, count(distinct case_id)::int as case_count from public.deadlines where status = 'overdue' group by kind order by kind`);
      expect(view).toEqual(base);
    });
  });

  it('is readable by staff, empty for a complainant, and refused to anon', async () => {
    await db.undo(async () => {
      await addDeadline(world.cases.a1, 'reminder', 'overdue');
      expect((await db.as(STAFF, 'select * from public.dashboard_overdue')).length).toBeGreaterThan(0);
      expect(await db.as(COMPLAINANT, 'select * from public.dashboard_overdue')).toEqual([]);
      expect(await errorOf(db.as(ANON, 'select * from public.dashboard_overdue'))).toMatch(/permission denied/);
    });
  });
});
