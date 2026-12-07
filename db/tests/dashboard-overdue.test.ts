// The overdue deadlines by kind (0018, dashboard_overdue). The count matches the rows the timers set to overdue;
// staff can read it, a signed-in complainant and anon cannot.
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
async function addDeadline(kind: string, status: string): Promise<void> {
  await db.as(SERVER,
    `insert into public.deadlines (case_id, kind, due_at, status, working_days, starts_on, last_day)
     values ($1, $2::public.deadline_kind,
       case when $2 = 'advocate_response' then (current_date::timestamp at time zone 'Africa/Nairobi') else now() - interval '1 day' end,
       $3::public.deadline_status,
       case when $2 = 'advocate_response' then 14 end,
       case when $2 = 'advocate_response' then current_date - 20 end,
       case when $2 = 'advocate_response' then current_date - 1 end)`,
    [world.cases.a1, kind, status]);
}

describe('dashboard_overdue (0018)', () => {
  it('counts the overdue deadlines by kind, and only those', async () => {
    await db.undo(async () => {
      await addDeadline('advocate_response', 'overdue');
      await addDeadline('advocate_response', 'overdue');
      await addDeadline('fee_note_6d', 'overdue');
      await addDeadline('fee_note_6d', 'open');
      const rows = await db.as<{ kind: string; deadline_count: number }>(STAFF, 'select kind, deadline_count from public.dashboard_overdue order by kind');
      expect(rows).toEqual([
        { kind: 'advocate_response', deadline_count: 2 },
        { kind: 'fee_note_6d', deadline_count: 1 },
      ]);
    });
  });

  it('matches a count worked out from the base table', async () => {
    await db.undo(async () => {
      await addDeadline('reminder', 'overdue');
      const view = await db.as<{ kind: string; deadline_count: number }>(STAFF, 'select kind, deadline_count from public.dashboard_overdue order by kind');
      const base = await db.as<{ kind: string; deadline_count: number }>(SERVER,
        `select kind::text as kind, count(*)::int as deadline_count from public.deadlines where status = 'overdue' group by kind order by kind`);
      expect(view).toEqual(base);
    });
  });

  it('is readable by staff, empty for a complainant, and refused to anon', async () => {
    await db.undo(async () => {
      await addDeadline('reminder', 'overdue');
      expect((await db.as(STAFF, 'select * from public.dashboard_overdue')).length).toBeGreaterThan(0);
      expect(await db.as(COMPLAINANT, 'select * from public.dashboard_overdue')).toEqual([]);
      expect(await errorOf(db.as(ANON, 'select * from public.dashboard_overdue'))).toMatch(/permission denied/);
    });
  });
});
