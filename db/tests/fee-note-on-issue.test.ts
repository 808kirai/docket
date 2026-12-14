// 0027: issuing a fee-note order makes its R09 deadline in the same transaction (R09 v1.6: "the date of the order" is
// the date the case moves to order_issued). 14 days from that date, rolled past excluded days, on the demo clock.
// Issuing again while one is open adds no second one; the seed (apply_transition) adds none.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deadlineExpiresAt } from '../../web/lib/rules/index';
import { FEE_NOTE_DAYS, RULES_VERSION } from '../../web/lib/rules/constants';
import { firstLastDay } from '../../web/lib/timers/schedule';
import type { Holiday } from '../../web/lib/timers/types';
import { inTransaction } from '../lib/db';
import { buildWorld, forceStatus, USERS, type World } from './fixture';
import { become, errorOf, SERVER, signedIn, startDb, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const SENIOR = signedIn(USERS.senior);
const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** A new case at order_drafted. `nested`: already inside a transaction (db.undo). */
async function freshCase(nested = false): Promise<string> {
  const [row] = await db.query<{ case_id: string }>(
    `select case_id from app.insert_case($1, 'en', 'web', 'advocate', 'Wakili Sampuli', now())`, [world.complainants.a]);
  const caseId = row!.case_id;
  await db.query('update public.cases set advocate_id = $2, assigned_officer_id = $3 where id = $1', [caseId, world.advocates.x, USERS.officer]);
  if (nested) await forceStatus(db, caseId, 'order_drafted');
  else await inTransaction(db, () => forceStatus(db, caseId, 'order_drafted'));
  return caseId;
}

/** An order draft on the case, approved by `approvals` different officers (0, 1 or 2). Written as the owner. */
async function orderDraft(caseId: string, kind: 'fee_note_order' | 'surrender_order', approvals: 0 | 1 | 2): Promise<void> {
  const status = approvals === 2 ? 'approved' : 'draft';
  await db.query(
    `insert into public.drafts (case_id, kind, body, version, rules_version, amount_cents, approved_by_1, approved_by_2, status)
     values ($1, $2, 'Order text', (select coalesce(max(version), 0) + 1 from public.drafts where case_id = $1), $3, $4, $5, $6, $7)`,
    [caseId, kind, RULES_VERSION, kind === 'surrender_order' ? 4_500_000 : null,
      approvals >= 1 ? USERS.officer : null, approvals === 2 ? USERS.senior : null, status]);
}

const issueAs = (caseId: string) => db.as<{ s: string }>(OFFICER, `select public.transition_case($1, 'order_issued'::public.case_status, null, null, null)::text as s`, [caseId]);
const feeDeadlines = (caseId: string) => db.query<{ starts_on: string; working_days: number | null; last_day: string; due_at: Date | string; served_at: unknown; rule_ref: string; status: string }>(
  `select starts_on::text as starts_on, working_days, last_day::text as last_day, due_at, served_at, rule_ref, status::text as status
   from public.deadlines where case_id = $1 and kind = 'fee_note_6d' order by created_at`, [caseId]);
const nairobiToday = async () => (await db.query<{ d: string }>(`select (app.clock_now() at time zone 'Africa/Nairobi')::date::text as d`))[0]!.d;
const holidays = async (): Promise<Holiday[]> => (await db.query<{ date: string; kind: Holiday['kind']; announced_on: string | null }>(
  'select date::text as date, kind::text as kind, announced_on::text as announced_on from public.public_holidays'))
  .map((h) => ({ date: h.date, kind: h.kind, announcedOn: h.announced_on }));

describe('R09: issuing a fee-note order makes its deadline', () => {
  it('one R09 deadline, 14 days from the Nairobi date of the issue, with no served_at', async () => {
    const c = await freshCase();
    await orderDraft(c, 'fee_note_order', 2);
    expect(await issueAs(c)).toEqual([{ s: 'order_issued' }]);
    const today = await nairobiToday();
    const last = firstLastDay('fee_note_6d', today, null, await holidays());
    const rows = await feeDeadlines(c);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ starts_on: today, working_days: null, last_day: last, served_at: null, rule_ref: 'R09', status: 'open' });
    expect(new Date(rows[0]!.due_at).toISOString()).toBe(deadlineExpiresAt(last));
    expect(last >= addDays(today, FEE_NOTE_DAYS)).toBe(true);
  });

  it('a fee-note order issued with a surrender order makes one deadline too', async () => {
    const c = await freshCase();
    await orderDraft(c, 'fee_note_order', 2);
    await orderDraft(c, 'surrender_order', 2);
    await issueAs(c);
    expect(await feeDeadlines(c)).toHaveLength(1);
  });

  it('a surrender-only order makes no fee-note deadline', async () => {
    const c = await freshCase();
    await orderDraft(c, 'surrender_order', 2);
    expect(await issueAs(c)).toEqual([{ s: 'order_issued' }]);
    expect(await feeDeadlines(c)).toEqual([]);
  });

  it('an open fee-note deadline already on the case: issuing adds no second one', async () => {
    const c = await freshCase();
    await orderDraft(c, 'fee_note_order', 2);
    await db.query(
      `insert into public.deadlines (case_id, kind, starts_on, last_day, due_at, rule_ref) values ($1, 'fee_note_6d', '2026-12-01', '2026-12-15', $2, 'R09')`,
      [c, deadlineExpiresAt('2026-12-15')]);
    await issueAs(c);
    expect(await feeDeadlines(c)).toMatchObject([{ starts_on: '2026-12-01', last_day: '2026-12-15' }]);
  });

  it('app.add_fee_note_deadline run twice makes one deadline', async () => {
    await db.undo(async () => {
      const c = await freshCase(true);
      await orderDraft(c, 'fee_note_order', 2);
      await db.query('select app.add_fee_note_deadline($1)', [c]);
      await db.query('select app.add_fee_note_deadline($1)', [c]);
      expect(await feeDeadlines(c)).toHaveLength(1);
    });
  });

  it('a refused issue (approved by one officer only) makes no deadline, and the case does not move', async () => {
    const c = await freshCase();
    await orderDraft(c, 'fee_note_order', 1);
    expect(await errorOf(issueAs(c))).toContain('order_not_approved');
    expect(await feeDeadlines(c)).toEqual([]);
    expect((await db.query<{ s: string }>('select status::text as s from public.cases where id = $1', [c]))[0]!.s).toBe('order_drafted');
  });

  it('the seed path (app.apply_transition directly) adds no deadline', async () => {
    const c = await freshCase();
    await orderDraft(c, 'fee_note_order', 2);
    await db.query(`select app.apply_transition($1, 'order_issued', 'officer', $2, null, null, null, now())`, [c, USERS.officer]);
    expect(await feeDeadlines(c)).toEqual([]);
  });

  it('a move that is not to order_issued makes no fee-note deadline', async () => {
    const c = await freshCase();
    await orderDraft(c, 'fee_note_order', 2);
    await db.as(OFFICER, `select public.transition_case($1, 'ledger_review'::public.case_status, null, null, null)`, [c]);
    expect(await feeDeadlines(c)).toEqual([]);
  });

  it('the senior officer may issue it as well, and the deadline is the same', async () => {
    const c = await freshCase();
    await orderDraft(c, 'fee_note_order', 2);
    await db.as(SENIOR, `select public.transition_case($1, 'order_issued'::public.case_status, null, null, null)`, [c]);
    expect(await feeDeadlines(c)).toHaveLength(1);
  });
});

describe('R09 on the demo clock: run_timers suggests the fee assessment at +15 days', () => {
  it('nothing at +14 days, "the Commission may assess the fee" at +15', async () => {
    await db.undo(async () => {
      // Put the demo clock on a Tuesday whose 14th day is not a holiday, so the period is not rolled.
      const hs = await holidays();
      let offset = 0;
      for (; offset < 60; offset += 1) {
        await db.query('update public.timer_state set demo_clock_enabled = true, demo_offset_days = $1', [offset]);
        const day = await nairobiToday();
        const end = addDays(day, FEE_NOTE_DAYS);
        if (new Date(`${day}T00:00:00Z`).getUTCDay() === 2 && !hs.some((h) => h.date === end)) break;
      }
      const c = await freshCase(true);
      await orderDraft(c, 'fee_note_order', 2);
      await become(db, OFFICER);
      await db.query(`select public.transition_case($1, 'order_issued'::public.case_status, null, null, null)`, [c]);
      await db.run('reset role');
      const today = await nairobiToday();
      expect(await feeDeadlines(c)).toMatchObject([{ starts_on: today, last_day: addDays(today, 14) }]);

      const runTimers = async () => {
        await become(db, SERVER);
        await db.query(`select public.run_timers('{0.5,0.9}'::numeric[], null)`);
        await db.run('reset role');
      };
      const kinds = async () => (await db.query<{ k: string }>(`select kind::text as k from public.timer_events where case_id = $1`, [c])).map((e) => e.k);
      await become(db, SERVER);
      await db.query(`select public.finish_holiday_recompute((select coalesce(jsonb_agg(jsonb_build_object('date', date, 'kind', kind, 'announced_on', announced_on)), '[]'::jsonb) from public.public_holidays))`);
      await db.run('reset role');

      await db.query('update public.timer_state set demo_offset_days = demo_offset_days + 14');
      await runTimers();
      expect(await kinds()).toEqual([]);
      expect(await feeDeadlines(c)).toMatchObject([{ status: 'open' }]);

      await become(db, OFFICER);
      await db.query('select public.skip_demo_clock(1)');
      await db.run('reset role');
      await runTimers();
      expect(await kinds()).toEqual(['suggest_assess_fee']);
      expect(await feeDeadlines(c)).toMatchObject([{ status: 'overdue' }]);
      expect((await db.query<{ s: string }>('select status::text as s from public.cases where id = $1', [c]))[0]!.s).toBe('order_issued');
    });
  });
});
