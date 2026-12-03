// WP11: timers. Reminders, overdue answers, fee-note suggestions, the demo clock, and holidays that move
// deadlines later. Every event happens once, however often the job runs.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deadlineExpiresAt } from '../../web/lib/rules/index';
import { answerDeadlineRow, feeNoteDeadlineRow, reminderInstant, runTimerJob } from '../../web/lib/timers';
import { inTransaction } from '../lib/db';
import { PEOPLE } from '../seed/data';
import { addDays, DEFAULT_DEMO_DATE, nairobi } from '../seed/demo-date';
import { rebuildDemo } from '../seed/rebuild';
import { buildWorld, STRANGER, USERS, type World } from './fixture';
import { ANON, become, errorOf, SERVER, SERVER_URL, signedIn, startDb, startEmptyDb, type Caller, type TestDb } from './harness';
import { sqlTimerDb } from './timer-db';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

type Counts = Record<string, number>;
const FRACTIONS = '{0.5,0.9}';
// a1's answer deadline (the fixture): served Mon 30 Nov 2026, 10 working days, last day Mon 14 Dec.
// The window runs from 21:00 UTC on 29 Nov (00:00 Nairobi on the 30th) to 21:00 UTC on 14 Dec: 15 days.
const R50 = '2026-12-07T09:00:00Z';
const R90 = '2026-12-13T09:00:00Z';
const DUE = '2026-12-14T21:00:00Z';

/** Runs `work` as the server key, inside the test's transaction. */
async function asServer<T>(work: () => Promise<T>): Promise<T> {
  await become(db, SERVER);
  try {
    return await work();
  } finally {
    await db.run('reset role').catch(() => undefined); // after an error the transaction is over: keep the first error
  }
}
const run = (now: string | null, fractions = FRACTIONS) => asServer(async () =>
  (await db.query<{ r: Counts }>('select public.run_timers($1::numeric[], $2::timestamptz) as r', [fractions, now]))[0]!.r);
const HOLIDAYS_JSON = `(select coalesce(jsonb_agg(jsonb_build_object('date', date, 'kind', kind, 'announced_on', announced_on)), '[]'::jsonb)
  from public.public_holidays)`;
const settle = () => asServer(async () => {
  await db.query(`select public.finish_holiday_recompute(${HOLIDAYS_JSON})`);
});
/** A gazetted holiday, announced on 30 Nov 2026 unless told otherwise: before every deadline here, so it counts. */
const addHoliday = (date: string, announcedOn: string | null = '2026-11-30') => db.query(
  `insert into public.public_holidays (date, name, kind, announced_on) values ($1, 'Gazetted holiday', 'gazetted', $2)`, [date, announcedOn]);
/** A gazetted holiday with no announcement date yet: an officer checks it, and it does not count. */
const addUndated = (date: string) => addHoliday(date, null);
const job = (now: string, hooks?: Parameters<typeof sqlTimerDb>[1]) => runTimerJob(sqlTimerDb(db, hooks), { now: new Date(now) });

/** Only a1's deadline is in play, and an officer is assigned to a1. */
async function prepare() {
  await db.query(`update public.deadlines set status = 'cancelled' where case_id <> $1 and kind in ('advocate_response', 'fee_note_6d')`, [world.cases.a1]);
  await db.query('update public.cases set assigned_officer_id = $2 where id = $1', [world.cases.a1, USERS.officer]);
  await settle();
}
const events = async (caseId = world.cases.a1) => (await db.query<{ kind: string; key: string; skipped: boolean }>(
  `select kind::text as kind, key, skipped from public.timer_events where case_id = $1 order by fired_at, kind::text, key`, [caseId]))
  .map((e) => `${e.kind}:${e.key}${e.skipped ? ':skipped' : ''}`);
const notifications = (caseId = world.cases.a1) => db.query<{ template: string; channel: string; recipient_id: string | null; status: string }>(
  `select template, channel::text as channel, recipient_id, status::text as status from public.notifications
   where case_id = $1 and timer_event_id is not null order by template`, [caseId]);
const deadlineOf = async (kind = 'advocate_response', caseId = world.cases.a1) => (await db.query<{ status: string; last_day: string; due_at: string }>(
  `select status::text as status, last_day::text as last_day, due_at::text as due_at from public.deadlines where case_id = $1 and kind = $2 and status <> 'cancelled'`,
  [caseId, kind]))[0]!;
const caseStatus = async (caseId = world.cases.a1) => (await db.query<{ status: string }>('select status::text as status from public.cases where id = $1', [caseId]))[0]!.status;
const NOTHING = { reminders_sent: 0, reminders_skipped: 0, overdue: 0, fee_suggestions: 0, errors: 0 };

describe('M7: the demo script, once each', () => {
  it('sends the reminders at 50% and 90%, then makes the case overdue and suggests the next step', async () => {
    await db.undo(async () => {
      await prepare();
      expect(await run('2026-12-07T08:59:59Z')).toEqual(NOTHING);
      expect(await events()).toEqual([]);

      expect(await run(R50)).toEqual({ ...NOTHING, reminders_sent: 1 });
      expect(await events()).toEqual(['reminder:0.5']);
      expect(await notifications()).toEqual([{ template: 'reminder_50', channel: 'sms', recipient_id: USERS.advocateX, status: 'queued' }]);
      expect(await run(R50)).toEqual(NOTHING); // the same run again: nothing twice
      expect(await run('2026-12-10T00:00:00Z')).toEqual(NOTHING);

      expect(await run(R90)).toEqual({ ...NOTHING, reminders_sent: 1 });
      expect((await notifications()).map((n) => n.template)).toEqual(['reminder_50', 'reminder_90']);
      expect(await run('2026-12-14T20:59:59Z')).toEqual(NOTHING); // one second before the expiry

      expect(await run(DUE)).toEqual({ ...NOTHING, overdue: 1 });
      expect(await events()).toEqual(['reminder:0.5', 'reminder:0.9', 'overdue:', 'suggest_investigate:']);
      expect(await deadlineOf()).toMatchObject({ status: 'overdue' });
      expect(await caseStatus()).toBe('overdue');
      expect((await notifications()).filter((n) => n.template === 'case_overdue'))
        .toEqual([{ template: 'case_overdue', channel: 'web', recipient_id: USERS.officer, status: 'queued' }]);
      expect(await db.query(`select to_status::text as to_status, actor_type::text as actor, actor_id from public.case_events where case_id = $1 order by at desc limit 1`, [world.cases.a1]))
        .toEqual([{ to_status: 'overdue', actor: 'system', actor_id: null }]);

      const before = await events();
      expect(await run(DUE)).toEqual(NOTHING);
      expect(await run('2026-12-30T00:00:00Z')).toEqual(NOTHING);
      expect(await events()).toEqual(before);
    });
  });

  it('the timer never escalates: overdue -> escalated is the officer\'s move, and the system cannot make it', async () => {
    await db.undo(async () => {
      await prepare();
      await run(DUE);
      await become(db, signedIn(USERS.officer));
      expect(await db.query(`select public.transition_case($1, 'escalated') as s`, [world.cases.a1])).toEqual([{ s: 'escalated' }]);
      await db.run('reset role');
    });
    expect(await errorOf(db.undo(async () => {
      await prepare();
      await run(DUE);
      await asServer(() => db.query(`select public.transition_case($1, 'escalated')`, [world.cases.a1]));
    }))).toBe('42501 actor_not_allowed');
  });

  it('one run that passes both reminders queues only the later one and records the earlier as skipped', async () => {
    await db.undo(async () => {
      await prepare();
      expect(await run('2026-12-13T12:00:00Z')).toEqual({ ...NOTHING, reminders_sent: 1, reminders_skipped: 1 });
      expect(await events()).toEqual(['reminder:0.5:skipped', 'reminder:0.9']);
      expect((await notifications()).map((n) => n.template)).toEqual(['reminder_90']);
      expect(await run('2026-12-13T13:00:00Z')).toEqual(NOTHING);
    });
  });

  it('a first run after the expiry sends no reminder at all, and still makes the case overdue', async () => {
    await db.undo(async () => {
      await prepare();
      expect(await run('2026-12-15T00:00:00Z')).toEqual({ ...NOTHING, reminders_skipped: 2, overdue: 1 });
      expect(await events()).toEqual(['overdue:', 'reminder:0.5:skipped', 'reminder:0.9:skipped', 'suggest_investigate:']); // one moment: by kind
      expect((await notifications()).map((n) => n.template)).toEqual(['case_overdue']);
    });
  });

  it('a reply that gets in first: a case no longer waiting for the advocate is left alone', async () => {
    await db.undo(async () => {
      await prepare();
      await db.query(`select app.apply_transition($1, 'advocate_responded', 'advocate', $2, null, null, null, now())`, [world.cases.a1, USERS.advocateX]);
      expect(await run(DUE)).toEqual(NOTHING);
      expect(await events()).toEqual([]);
      expect(await caseStatus()).toBe('advocate_responded');
      expect(await deadlineOf()).toMatchObject({ status: 'open' });
    });
  });

  it('R09: after the fee-note deadline the Commission is shown "may assess the fee", and nothing is decided', async () => {
    await db.undo(async () => {
      await prepare();
      await db.query(`update public.deadlines set status = 'cancelled' where case_id = $1 and kind = 'advocate_response'`, [world.cases.a1]);
      // order dated Tue 1 Dec: 14 days is Tue 15 Dec; "served" is later, and never matters (Q8)
      const row = feeNoteDeadlineRow({ caseId: world.cases.a1, orderDate: '2026-12-01', holidays: ['2026-12-25'] });
      await db.query(
        `insert into public.deadlines (case_id, kind, starts_on, last_day, due_at, served_at, rule_ref) values ($1, $2, $3, $4, $5, '2026-12-20T09:00:00Z', $6)`,
        [row.case_id, row.kind, row.starts_on, row.last_day, row.due_at, row.rule_ref]);
      const before = await caseStatus();

      expect(await run('2026-12-15T20:59:59Z')).toEqual(NOTHING);
      expect(await run('2026-12-15T21:00:00Z')).toEqual({ ...NOTHING, fee_suggestions: 1 });
      expect(await events()).toEqual(['suggest_assess_fee:']);
      expect(await deadlineOf('fee_note_6d')).toMatchObject({ status: 'overdue' });
      expect(await caseStatus()).toBe(before);
      expect(await notifications()).toEqual([{ template: 'fee_note_expired', channel: 'web', recipient_id: USERS.officer, status: 'queued' }]);
      expect(await run('2026-12-16T00:00:00Z')).toEqual(NOTHING);
    });
  });

  it('only advocate answers and fee notes are scanned: the other kinds are left for their own work packages', async () => {
    await db.undo(async () => {
      await prepare();
      await db.query(`update public.deadlines set status = 'cancelled' where case_id = $1 and kind = 'advocate_response'`, [world.cases.a1]);
      await db.query(`insert into public.deadlines (case_id, kind, due_at) values ($1, 'instalment', '2026-12-01T00:00:00Z')`, [world.cases.a1]);
      expect(await run('2027-06-01T00:00:00Z')).toEqual(NOTHING);
      expect(await events()).toEqual([]);
    });
  });

  it('refuses reminder fractions that are not between 0 and 1', async () => {
    for (const bad of ['{0}', '{1}', '{-0.5}', '{1.5}', '{0.5,NULL}']) {
      expect(await errorOf(db.undo(async () => { await prepare(); await run(DUE, bad); })), bad).toBe('22023 reminder_fractions_invalid');
    }
    expect(await errorOf(db.undo(async () => { await prepare(); await asServer(() => db.query('select public.run_timers(null, null)')); }))).toBe('22023 reminder_fractions_invalid');
  });
});

describe('R03: a new holiday moves open answer deadlines later, and only those', () => {
  it('moves the deadline once, tells the advocate, and the reminders and the expiry follow it', async () => {
    await db.undo(async () => {
      await prepare();
      expect(await run(R50)).toEqual({ ...NOTHING, reminders_sent: 1 });
      await addHoliday('2026-12-09'); // a Wednesday inside the period

      const first = await job('2026-12-10T00:00:00Z');
      expect(first).toMatchObject({ moved: 1, attempts: 1 });
      expect(await deadlineOf()).toMatchObject({ status: 'open', last_day: '2026-12-15' });
      expect(Number((await db.query<{ ms: string }>(
        `select (extract(epoch from due_at) * 1000)::text as ms from public.deadlines where case_id = $1 and kind = 'advocate_response' and status = 'open'`, [world.cases.a1]))[0]!.ms))
        .toBe(Date.parse(deadlineExpiresAt('2026-12-15')));
      expect(await events()).toEqual(['reminder:0.5', 'deadline_moved:2026-12-15']);
      expect((await notifications()).filter((n) => n.template === 'deadline_moved'))
        .toEqual([{ template: 'deadline_moved', channel: 'sms', recipient_id: USERS.advocateX, status: 'queued' }]);

      // the same holidays again: nothing moves, nothing is announced twice
      expect(await job('2026-12-10T01:00:00Z')).toMatchObject({ moved: 0 });
      expect(await events()).toEqual(['reminder:0.5', 'deadline_moved:2026-12-15']);

      // the old expiry passes with the case still waiting; the second reminder follows the new window (16 days: 06:36 UTC on the 14th)
      await job(R90);
      expect(await events()).toEqual(['reminder:0.5', 'deadline_moved:2026-12-15']);
      await job('2026-12-14T07:00:00Z');
      expect((await events()).slice(-1)).toEqual(['reminder:0.9']);
      expect(await job(DUE)).toMatchObject({ counts: { overdue: 0 } });
      expect(await caseStatus()).toBe('awaiting_advocate');
      expect(await job('2026-12-15T21:00:00Z')).toMatchObject({ counts: { overdue: 1 } });
      expect(await caseStatus()).toBe('overdue');
    });
  });

  it('a holiday on a weekend, or after the last day, moves nothing and announces nothing', async () => {
    await db.undo(async () => {
      await prepare();
      await addHoliday('2026-12-12'); // a Saturday
      await addHoliday('2026-12-28');
      expect(await job('2026-12-10T00:00:00Z')).toMatchObject({ moved: 0 });
      expect(await deadlineOf()).toMatchObject({ last_day: '2026-12-14' });
      expect(await events()).toEqual(['reminder:0.5']); // the 50% reminder is due by then; no deadline_moved
    });
  });

  it('a holiday announced after the last day does not count, even if it falls inside the period', async () => {
    await db.undo(async () => {
      await prepare();
      await addHoliday('2026-12-10', '2026-12-15'); // announced the day after the last day
      expect(await job('2026-12-10T00:00:00Z')).toMatchObject({ moved: 0 });
      expect(await deadlineOf()).toMatchObject({ last_day: '2026-12-14' });
    });
  });

  it('boundary: a holiday announced the day before the last day, or on it, counts; the day after does not', async () => {
    for (const [announcedOn, counts] of [['2026-12-13', true], ['2026-12-14', true], ['2026-12-15', false]] as const) {
      await db.undo(async () => {
        await prepare();
        await addHoliday('2026-12-10', announcedOn);
        // the run is after the old expiry (21:00 UTC on the 14th) and before the new one, if the holiday counts
        const result = await job('2026-12-15T12:00:00Z');
        expect(result, announcedOn).toMatchObject({ moved: counts ? 1 : 0, counts: { overdue: counts ? 0 : 1 } });
        expect(await deadlineOf(), announcedOn).toMatchObject({ last_day: counts ? '2026-12-15' : '2026-12-14' });
      });
    }
  });

  it('decided (R03): an overdue deadline whose holiday counts gets a corrected last day; the advocate and the officer are told; the status stays overdue', async () => {
    await db.undo(async () => {
      await prepare();
      expect(await job(DUE)).toMatchObject({ counts: { overdue: 1 } });
      await addHoliday('2026-12-10', '2026-12-02');
      expect(await job('2026-12-20T00:00:00Z')).toMatchObject({ moved: 1, counts: { overdue: 0 } });
      expect(await deadlineOf('advocate_response')).toMatchObject({ status: 'overdue', last_day: '2026-12-15' });
      expect(await caseStatus()).toBe('overdue');
      expect((await events()).filter((e) => e.startsWith('deadline_moved'))).toEqual(['deadline_moved:2026-12-15']);
      expect((await notifications()).filter((n) => n.template.startsWith('deadline_moved'))).toEqual([
        { template: 'deadline_moved', channel: 'sms', recipient_id: USERS.advocateX, status: 'queued' },
        { template: 'deadline_moved_officer', channel: 'web', recipient_id: USERS.officer, status: 'queued' },
      ]);
    });
  });

  it('decided (R03): once the case has moved on to escalated, nothing moves: the officer alone is told', async () => {
    await db.undo(async () => {
      await prepare();
      expect(await job(DUE)).toMatchObject({ counts: { overdue: 1 } });
      await db.query(`select app.apply_transition($1, 'escalated', 'officer', $2, null, null, null, now())`, [world.cases.a1, USERS.officer]);
      await addHoliday('2026-12-10', '2026-12-02');
      expect(await job('2026-12-20T00:00:00Z')).toMatchObject({ moved: 0 });
      expect(await deadlineOf()).toMatchObject({ status: 'overdue', last_day: '2026-12-14' });
      expect(await caseStatus()).toBe('escalated');
      expect(await events()).toContain('holiday_check:day:2026-12-15');
      expect((await notifications()).filter((n) => n.template === 'holiday_check')).toEqual([
        { template: 'holiday_check', channel: 'web', recipient_id: USERS.officer, status: 'queued' },
      ]);
    });
  });

  it('an undated holiday moves nothing and the officer is told; once its announcement date is filled in, it counts', async () => {
    await db.undo(async () => {
      await prepare();
      await addUndated('2026-12-10');
      expect(await job('2026-12-10T00:00:00Z')).toMatchObject({ moved: 0 });
      expect(await deadlineOf()).toMatchObject({ last_day: '2026-12-14' });
      expect(await events()).toContain('holiday_check:holiday:2026-12-10');
      await db.query(`update public.public_holidays set announced_on = '2026-12-02' where date = '2026-12-10'`);
      expect(await job('2026-12-10T01:00:00Z')).toMatchObject({ moved: 1 });
      expect(await deadlineOf()).toMatchObject({ last_day: '2026-12-15' });
    });
  });

  it('chained: a holiday on the moved last day moves it again, in one run', async () => {
    await db.undo(async () => {
      await prepare();
      await addHoliday('2026-12-10', '2026-12-13'); // 14 Dec -> 15 Dec
      await addHoliday('2026-12-15', '2026-12-13'); // 15 Dec -> 16 Dec: announced before the new last day
      expect(await job('2026-12-10T00:00:00Z')).toMatchObject({ moved: 1 });
      expect(await deadlineOf()).toMatchObject({ last_day: '2026-12-16' });
      expect((await events()).filter((e) => e.startsWith('deadline_moved'))).toEqual(['deadline_moved:2026-12-16']);
    });
  });

  it('decided (R09): a counting holiday moves a fee-note deadline only when it falls on the last day; the advocate and the officer are told', async () => {
    await db.undo(async () => {
      await prepare();
      await db.query(`update public.deadlines set status = 'cancelled' where case_id = $1 and kind = 'advocate_response'`, [world.cases.a1]);
      const row = feeNoteDeadlineRow({ caseId: world.cases.a1, orderDate: '2026-12-01', holidays: [] });
      await db.query(`insert into public.deadlines (case_id, kind, starts_on, last_day, due_at, rule_ref) values ($1, $2, $3, $4, $5, $6)`,
        [row.case_id, row.kind, row.starts_on, row.last_day, row.due_at, row.rule_ref]);
      await addHoliday('2026-12-10', '2026-12-02'); // inside the period, not on the last day
      expect(await job('2026-12-11T00:00:00Z')).toMatchObject({ moved: 0 });
      expect(await deadlineOf('fee_note_6d')).toMatchObject({ last_day: row.last_day });
      await addHoliday(row.last_day, '2026-12-02'); // on the last day (15 Dec)
      expect(await job('2026-12-12T00:00:00Z')).toMatchObject({ moved: 1 });
      expect(await deadlineOf('fee_note_6d')).toMatchObject({ status: 'open', last_day: '2026-12-16' });
      expect((await notifications()).filter((n) => n.template.startsWith('deadline_moved')).map((n) => `${n.template}:${n.channel}`))
        .toEqual(['deadline_moved:sms', 'deadline_moved_officer:web']);
    });
  });

  it('the job reads the demo clock when it is not given a time', async () => {
    await db.undo(async () => {
      await db.query('update public.timer_state set demo_clock_enabled = true, demo_offset_days = 3');
      const [row] = await db.query<{ d: number }>('select extract(epoch from (app.clock_now() - now()))::float8 as d');
      expect(Math.round(row!.d)).toBe(3 * 86400);
    });
  });

  it('what decides is the status of the deadline: one that is still open moves, even if its time has just passed', async () => {
    await db.undo(async () => {
      await prepare();
      await addHoliday('2026-12-10');
      expect(await job('2026-12-15T00:30:00Z')).toMatchObject({ moved: 1, counts: { overdue: 0 } });
      expect(await deadlineOf('advocate_response')).toMatchObject({ status: 'open', last_day: '2026-12-15' });
      expect(await caseStatus()).toBe('awaiting_advocate');
    });
  });

  it('(a) a holiday added between the recompute and the run: nothing is marked overdue early, and the job counts it', async () => {
    await db.undo(async () => {
      await prepare();
      // At the old expiry, a holiday lands just after the job has worked the deadlines out.
      const result = await job(DUE, { beforeFirstRun: () => addHoliday('2026-12-10').then(() => undefined) });
      expect(result).toMatchObject({ attempts: 2, moved: 1, counts: { overdue: 0 } });
      expect(await caseStatus()).toBe('awaiting_advocate');
      expect(await deadlineOf()).toMatchObject({ status: 'open', last_day: '2026-12-15' });
    });
  });

  it('(a) the database itself refuses to run on holidays that were not counted', async () => {
    expect(await errorOf(db.undo(async () => {
      await prepare();
      await addHoliday('2026-12-10');
      await run(DUE);
    }))).toBe('55000 recompute_needed');
  });

  it('(b) if the recompute fails the timers do not run, and nobody else can run them in its place', async () => {
    await db.undo(async () => {
      await prepare();
      await addHoliday('2026-12-10');
      await expect(job(DUE, { failMove: true })).rejects.toMatchObject({ code: 'timer_db_failed' });
      expect(await caseStatus()).toBe('awaiting_advocate');
      expect(await events()).toEqual([]);
      expect(await errorOf(run(DUE))).toBe('55000 recompute_needed');
    });
  });

  it('only an open answer deadline moves, and only later', async () => {
    await db.undo(async () => {
      await prepare();
      const id = (await db.query<{ id: string }>(`select id from public.deadlines where case_id = $1 and kind = 'advocate_response'`, [world.cases.a1]))[0]!.id;
      const move = (day: string | null, now = '2026-12-01T00:00:00Z') => asServer(async () =>
        (await db.query<{ m: boolean }>('select public.move_deadline($1, $2::date, $3::timestamptz) as m', [id, day, now]))[0]!.m);
      expect(await move('2026-12-14')).toBe(false); // the same day
      expect(await move('2026-12-16')).toBe(true);
      expect(await move('2026-12-16')).toBe(false);
      expect(await asServer(async () => (await db.query<{ m: boolean }>(`select public.move_deadline($1, '2027-01-01') as m`, [world.cases.a1]))[0]!.m)).toBe(false); // not a deadline
      await db.query(`update public.deadlines set status = 'met' where id = $1`, [id]);
      expect(await move('2026-12-20')).toBe(false); // not open
      const reminder = (await db.query<{ id: string }>(`select id from public.deadlines where case_id = $1 and kind = 'reminder'`, [world.cases.a1]))[0]!.id;
      expect(await asServer(async () => (await db.query<{ m: boolean }>(`select public.move_deadline($1, '2026-12-16') as m`, [reminder]))[0]!.m)).toBe(false); // not an answer or a fee note
    });
    expect(await errorOf(db.undo(async () => {
      await prepare();
      const id = (await db.query<{ id: string }>(`select id from public.deadlines where case_id = $1 and kind = 'advocate_response'`, [world.cases.a1]))[0]!.id;
      await asServer(() => db.query(`select public.move_deadline($1, '2026-12-01', '2026-12-01T00:00:00Z')`, [id]));
    }))).toBe('22023 deadline_only_moves_later');
    expect(await errorOf(db.undo(() => asServer(() => db.query(`select public.move_deadline($1, null)`, [world.cases.a1]))))).toBe('22023 deadline_day_required');
  });

  it('P: the expiry the database sets is deadlineExpiresAt() of the new last day', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 700 }), async (later) => {
      await db.undo(async () => {
        await prepare();
        const id = (await db.query<{ id: string }>(`select id from public.deadlines where case_id = $1 and kind = 'advocate_response'`, [world.cases.a1]))[0]!.id;
        const day = addDays('2026-12-14', later);
        const moved = await asServer(async () => (await db.query<{ m: boolean }>(`select public.move_deadline($1, $2::date, '2026-12-01T00:00:00Z') as m`, [id, day]))[0]!.m);
        expect(moved).toBe(true);
        const [row] = await db.query<{ ms: string }>(`select (extract(epoch from due_at) * 1000)::text as ms from public.deadlines where id = $1`, [id]);
        expect(Number(row!.ms)).toBe(Date.parse(deadlineExpiresAt(day)));
      });
    }), { numRuns: 25 });
  });
});

describe('P: each event once, however the job is run', () => {
  const snapshot = async () => JSON.stringify([
    await db.query(`select case_id, deadline_id, kind::text as kind, key, skipped, fired_at from public.timer_events order by deadline_id, kind::text, key`),
    await db.query(`select case_id, template, channel::text as channel, recipient_id from public.notifications where timer_event_id is not null order by case_id, template`),
    await db.query(`select id, status::text as status from public.deadlines order by id`),
    await db.query(`select id, status::text as status from public.cases order by id`),
  ]);

  it('repeating a run, or running between the same times again, changes nothing; at most one event per kind and key', async () => {
    const start = Date.parse('2026-11-29T21:00:00Z');
    const hour = 3_600_000;
    const step = fc.tuple(fc.integer({ min: 0, max: 17 * 24 }), fc.integer({ min: 1, max: 3 }));
    await fc.assert(fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 7 }), async (steps) => {
      const hours = [...new Set(steps.map(([h]) => h))].sort((a, b) => a - b);
      const at = (h: number) => new Date(start + h * hour).toISOString();
      const withRepeats = steps.slice().sort((a, b) => a[0] - b[0]).flatMap(([h, times]) => Array.from({ length: times }, () => h));

      let repeated = '';
      let rows: string[] = [];
      await db.undo(async () => {
        await prepare();
        for (const h of withRepeats) expect((await run(at(h))).errors).toBe(0);
        repeated = await snapshot();
        rows = await events();
        for (const h of withRepeats) expect(await run(at(h))).toEqual(NOTHING); // the whole thing again: nothing
        expect(await snapshot()).toBe(repeated);
      });

      let once = '';
      await db.undo(async () => {
        await prepare();
        for (const h of hours) await run(at(h));
        once = await snapshot();
      });
      expect(repeated).toBe(once);

      // what it recorded makes sense
      const last = hours[hours.length - 1]!;
      expect(rows.filter((e) => e === 'overdue:').length).toBe(start + last * hour >= Date.parse(DUE) ? 1 : 0);
      expect(new Set(rows).size).toBe(rows.length);
    }), { numRuns: 25 });
  });

  it('the same event can never be recorded twice: the database refuses it, whoever tries', async () => {
    expect(await errorOf(db.undo(async () => {
      await prepare();
      await run(R50);
      await db.query(
        `insert into public.timer_events (case_id, deadline_id, kind, key, fired_at)
         select case_id, deadline_id, kind, key, fired_at from public.timer_events where case_id = $1 and kind = 'reminder'`, [world.cases.a1]);
    }))).toMatch(/^23505 .*timer_events_deadline_id_kind_key_key/);
  });

  it('while it runs, nobody can add a holiday: it holds a share lock on the holidays until the transaction ends', async () => {
    await db.undo(async () => {
      await prepare();
      expect(await db.query(`select 1 from pg_locks where relation = 'public.public_holidays'::regclass and pid = pg_backend_pid() and mode = 'ShareLock'`)).toEqual([]);
      await run(R50);
      expect(await db.query(`select mode from pg_locks where relation = 'public.public_holidays'::regclass and pid = pg_backend_pid() and mode = 'ShareLock'`))
        .toEqual([{ mode: 'ShareLock' }]);
    });
  });

  it('one deadline that fails does not stop the others, and leaves nothing half done; the next run does it', async () => {
    await db.undo(async () => {
      await db.query(`update public.cases set assigned_officer_id = $2 where id in ($1, $3)`, [world.cases.a1, USERS.officer, world.cases.b2]);
      await settle();
      await db.query(`create function public.poison_for_test() returns trigger language plpgsql as $$
        begin if new.case_id = '${world.cases.b2}' and new.template = 'case_overdue' then raise exception 'poison'; end if; return new; end $$`);
      await db.query('create trigger poison before insert on public.notifications for each row execute function public.poison_for_test()');
      expect(await run(DUE)).toEqual({ ...NOTHING, reminders_skipped: 2, overdue: 1, errors: 1 }); // a1 only: what b2 did before it failed is undone, counts included
      expect(await caseStatus(world.cases.a1)).toBe('overdue');
      expect(await caseStatus(world.cases.b2)).toBe('awaiting_advocate');
      expect(await events(world.cases.b2)).toEqual([]);
      expect(await deadlineOf('advocate_response', world.cases.b2)).toMatchObject({ status: 'open' });
      await db.query('drop trigger poison on public.notifications');
      expect(await run(DUE)).toEqual({ ...NOTHING, reminders_skipped: 2, overdue: 1 });
      expect(await caseStatus(world.cases.b2)).toBe('overdue');
    });
  });

  it('P: a reminder is sent at the time reminderInstant() says, and not a second before', async () => {
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 0, max: 900 }), fc.integer({ min: 2, max: 20 }), fc.constantFrom(0.25, 0.5, 0.75, 0.9),
      async (offset, workingDays, fraction) => {
        const servedOn = addDays('2026-06-01', offset);
        await db.undo(async () => {
          await prepare();
          await db.query(`delete from public.deadlines where case_id = $1 and kind = 'advocate_response'`, [world.cases.a1]);
          const row = answerDeadlineRow({ caseId: world.cases.a1, servedOn, workingDays, holidays: ['2026-12-25'] });
          await db.query(
            `insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at, rule_ref) values ($1, $2, $3, $4, $5, $6, $7)`,
            [row.case_id, row.kind, row.starts_on, row.working_days, row.last_day, row.due_at, row.rule_ref]);
          const instant = Date.parse(reminderInstant(servedOn, row.due_at, fraction));
          const key = String(fraction);
          await run(new Date(instant - 1000).toISOString(), `{${fraction}}`);
          expect(await events()).toEqual([]);
          await run(new Date(instant + 1000).toISOString(), `{${fraction}}`);
          expect(await events()).toEqual([`reminder:${key}`]);
        });
      }), { numRuns: 25 });
  });
});

describe('the demo clock', () => {
  const skip = (days: number) => db.query<{ n: number }>('select public.skip_demo_clock($1) as n', [days]);
  const enable = () => db.query('update public.timer_state set demo_clock_enabled = true');
  const asOfficer = async <T>(work: () => Promise<T>) => { await become(db, signedIn(USERS.officer)); try { return await work(); } finally { await db.run('reset role').catch(() => undefined); } };

  it('is off, and tells the time as it is, until the demo seed switches it on', async () => {
    expect(await db.query(`select demo_clock_enabled, demo_offset_days from public.timer_state`)).toEqual([{ demo_clock_enabled: false, demo_offset_days: 0 }]);
    expect(await db.query(`select app.clock_now() = now() as same`)).toEqual([{ same: true }]);
    expect(await errorOf(db.undo(() => asOfficer(() => skip(15))))).toBe('55000 demo_clock_disabled');
  });

  it('ignores the offset while it is off', async () => {
    await db.undo(async () => {
      await db.query('update public.timer_state set demo_offset_days = 5');
      expect(await db.query(`select app.clock_now() = now() as same`)).toEqual([{ same: true }]);
    });
  });

  it('moves forward by whole days when an officer skips, and only then', async () => {
    await db.undo(async () => {
      await enable();
      expect(await asOfficer(() => skip(15))).toEqual([{ n: 15 }]);
      expect(await asOfficer(() => skip(12))).toEqual([{ n: 27 }]);
      expect(await db.query(`select app.clock_now() - now() = interval '27 days' as ahead`)).toEqual([{ ahead: true }]);
    });
    expect(await db.query(`select demo_offset_days from public.timer_state`)).toEqual([{ demo_offset_days: 0 }]);
  });

  it('refuses a skip that is not a whole number of days from 1, or that goes past 365 in all', async () => {
    for (const days of [0, -3, 366]) {
      expect(await errorOf(db.undo(async () => { await enable(); await asOfficer(() => skip(days)); })), String(days)).toBe('22023 demo_clock_days');
    }
    expect(await errorOf(db.undo(async () => { await enable(); await asOfficer(() => skip(300)); await asOfficer(() => skip(66)); }))).toBe('22023 demo_clock_days');
    expect(await errorOf(db.undo(async () => { await enable(); await asOfficer(() => db.query('select public.skip_demo_clock(null)')); }))).toBe('22023 demo_clock_days');
  });

  it('is for officers: a senior officer may, nobody else may, and the server key is not an officer', async () => {
    const attempt = (caller: Caller) => db.undo(async () => { await enable(); await become(db, caller); await skip(1); });
    await attempt(signedIn(USERS.senior));
    for (const other of [USERS.commissioner, USERS.admin, USERS.complainantA, USERS.advocateX, STRANGER]) {
      expect(await errorOf(attempt(signedIn(other))), other).toBe('42501 actor_not_allowed');
    }
    expect(await errorOf(attempt(SERVER))).toMatch(/^42501 /); // not even allowed to call it
    expect(await errorOf(attempt(ANON))).toMatch(/^42501 /);
  });

  it('every skip is in the audit log, under the officer', async () => {
    await db.undo(async () => {
      await enable();
      await asOfficer(() => skip(15));
      expect(await db.query(
        `select actor_id, actor_db_role, before ->> 'demo_offset_days' as was, after ->> 'demo_offset_days' as now
         from public.audit_log where entity = 'timer_state' and action = 'update' and actor_id is not null`))
        .toEqual([{ actor_id: USERS.officer, actor_db_role: 'authenticated', was: '0', now: '15' }]);
    });
  });

  it('decides what "now" is for a run that is not told: skipping 30 days makes a notice served today overdue', async () => {
    await db.undo(async () => {
      await prepare();
      await db.query(`update public.deadlines set status = 'cancelled' where case_id = $1`, [world.cases.a1]);
      const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10); // Nairobi
      const row = answerDeadlineRow({ caseId: world.cases.a1, servedOn: today, workingDays: 10, holidays: ['2026-12-25'] });
      await db.query(`insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at, rule_ref) values ($1, $2, $3, $4, $5, $6, $7)`,
        [row.case_id, row.kind, row.starts_on, row.working_days, row.last_day, row.due_at, row.rule_ref]);
      expect(await run(null)).toEqual(NOTHING);
      await enable();
      await asOfficer(() => skip(30));
      expect(await run(null)).toMatchObject({ overdue: 1 });
      expect(await caseStatus()).toBe('overdue');
    });
  });
});

describe('who can see and do what', () => {
  it('only staff read the events and the state; nobody writes them directly, and nothing can be changed or deleted', async () => {
    await db.undo(async () => {
      await prepare();
      await run(DUE);
      const count = async (caller: Caller, table: string) => {
        await become(db, caller);
        try { return (await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`))[0]!.n; }
        finally { await db.run('reset role').catch(() => undefined); }
      };
      for (const table of ['timer_events', 'timer_state']) {
        for (const staff of [USERS.officer, USERS.senior, USERS.commissioner]) expect(await count(signedIn(staff), table), `${table} ${staff}`).toBeGreaterThan(0);
        for (const other of [USERS.complainantA, USERS.advocateX, USERS.admin, STRANGER]) expect(await count(signedIn(other), table), `${table} ${other}`).toBe(0);
      }
    });
    for (const table of ['timer_events', 'timer_state']) {
      expect(await errorOf(db.tryAs(ANON, `select count(*) from public.${table}`)), table).toMatch(/^42501 /);
    }
    expect(await errorOf(db.undo(async () => {
      await prepare(); await run(DUE);
      await db.query(`update public.timer_events set skipped = true`);
    }))).toBe('42501 append_only');
    expect(await errorOf(db.undo(async () => {
      await prepare(); await run(DUE);
      await db.query('delete from public.timer_events');
    }))).toBe('42501 append_only');
    for (const caller of [signedIn(USERS.officer), SERVER, signedIn(USERS.admin)]) {
      expect(await errorOf(db.tryAs(caller, `insert into public.timer_events (case_id, deadline_id, kind, fired_at) values ($1, $1, 'overdue', now())`, [world.cases.a1]))).toMatch(/^42501 /);
      expect(await errorOf(db.tryAs(caller, `update public.timer_state set demo_clock_enabled = true`))).toMatch(/^42501 /);
    }
  });

  it('a timer notification is one per event and template, and its event must be of its own case', async () => {
    const reminder = async () => {
      await prepare();
      await run(R50);
      return (await db.query<{ id: string }>(`select id from public.timer_events where case_id = $1 and kind = 'reminder'`, [world.cases.a1]))[0]!.id;
    };
    expect(await errorOf(db.undo(async () => {
      const event = await reminder();
      await db.query(`insert into public.notifications (case_id, channel, template, timer_event_id) values ($1, 'sms', 'reminder_50', $2)`, [world.cases.a1, event]);
    }))).toMatch(/^23505 .*notifications_timer_event_template_key/);
    expect(await errorOf(db.undo(async () => {
      const event = await reminder();
      await db.query(`insert into public.notifications (case_id, channel, template, timer_event_id) values ($1, 'sms', 'another', $2)`, [world.cases.b1, event]);
    }))).toMatch(/^23503 /);
  });

  it('only the server key runs the timers, moves a deadline or records the recompute', async () => {
    const calls = [
      `select public.run_timers('{0.5}'::numeric[], now())`,
      `select public.move_deadline(gen_random_uuid(), '2027-01-01')`,
      `select public.finish_holiday_recompute('[]'::jsonb)`,
    ];
    for (const caller of [ANON, signedIn(USERS.officer), signedIn(USERS.senior), signedIn(USERS.admin), signedIn(USERS.advocateX)]) {
      for (const sql of calls) expect(await errorOf(db.tryAs(caller, sql)), `${caller.sub ?? caller.role} ${sql}`).toMatch(/^42501 /);
    }
  });

  it('is in the audit log: the events, the notifications and the deadline change, with no actor but the server', async () => {
    await db.undo(async () => {
      await prepare();
      await run(R50);
      await run(DUE);
      const entries = await db.query<{ entity: string; action: string; actor_id: string | null; actor_db_role: string }>(
        `select entity, action, actor_id, actor_db_role from public.audit_log
         where case_id = $1 and entity in ('timer_events', 'notifications', 'deadlines') and actor_db_role = 'service_role'
           and (entity <> 'deadlines' or action = 'update') order by entity, created_at, at`, [world.cases.a1]);
      expect([...new Set(entries.map((e) => e.entity))]).toEqual(['deadlines', 'notifications', 'timer_events']);
      expect(entries.every((e) => e.actor_id === null)).toBe(true);
      expect(entries.filter((e) => e.entity === 'timer_events').map((e) => e.action)).toEqual(['insert', 'insert', 'insert', 'insert']); // reminder, reminder skipped, overdue, suggestion
    });
  });
});

describe('the seeded demo, end to end', () => {
  let seeded: TestDb;
  beforeAll(async () => {
    seeded = await startEmptyDb();
    for (const person of Object.values(PEOPLE)) await seeded.query('insert into auth.users (id, email) values ($1, $2)', [person.id, person.email]);
    await inTransaction(seeded, () => rebuildDemo(seeded, DEFAULT_DEMO_DATE));
  });
  afterAll(() => seeded.close());

  it('the demo seed switches the demo clock on', async () => {
    expect(await seeded.query('select demo_clock_enabled, demo_offset_days from public.timer_state')).toEqual([{ demo_clock_enabled: true, demo_offset_days: 0 }]);
  });

  it("Brian's notice: a reminder at the start, the second before the end, then overdue with \"investigate\" suggested", async () => {
    const T = DEFAULT_DEMO_DATE;
    const atNairobi = (day: string) => new Date(nairobi(day, '09:00'));
    const [brian] = await seeded.query<{ case_id: string }>(`select case_id from public.deadlines where kind = 'advocate_response'`);
    await inTransaction(seeded, async () => {
      const timers = sqlTimerDb(seeded);
      const at = (day: string) => runTimerJob(timers, { now: atNairobi(day) });
      expect((await at(T)).counts).toMatchObject({ remindersSent: 1, overdue: 0 });
      expect((await at(addDays(T, 4))).counts).toMatchObject({ remindersSent: 1, overdue: 0 }); // 90% of the window
      expect((await at(addDays(T, 4))).counts).toMatchObject({ remindersSent: 0, overdue: 0 });
      expect((await at(addDays(T, 15))).counts).toMatchObject({ remindersSent: 0, overdue: 1, errors: 0 }); // the +15 day step
      expect((await seeded.query<{ status: string }>('select status::text as status from public.cases where id = $1', [brian!.case_id]))[0]!.status).toBe('overdue');
      expect((await seeded.query<{ kind: string }>(`select kind::text as kind from public.timer_events where case_id = $1 order by fired_at, kind::text`, [brian!.case_id])).map((e) => e.kind))
        .toEqual(['reminder', 'reminder', 'overdue', 'suggest_investigate']);
    });
  });
});

describe('two connections at once (a real server)', () => {
  it.skipIf(!SERVER_URL)('nobody can add a holiday while the timers run, and it is possible straight after', async () => {
    const main = await startDb();
    const other = await main.connect();
    try {
      await main.run('begin');
      await become(main, SERVER);
      await main.query(`select public.finish_holiday_recompute('[]'::jsonb)`);
      await main.query(`select public.run_timers('{0.5}'::numeric[], now())`);
      await other.run(`set lock_timeout = '300ms'`);
      expect(await errorOf(other.query(`insert into public.public_holidays (date, name, kind) values ('2027-03-01', 'x', 'fixed')`))).toMatch(/^55P03 /);
      await main.run('rollback');
      expect(await other.query(`insert into public.public_holidays (date, name, kind) values ('2027-03-01', 'x', 'fixed') returning date::text as d`)).toEqual([{ d: '2027-03-01' }]);
    } finally {
      await other.close();
      await main.close();
    }
  });

  it.skipIf(!SERVER_URL)('two runs at the same moment make each event once', async () => {
    const first = await startDb();
    const second = await first.connect();
    try {
      const w = await buildWorld(first);
      await first.query(`update public.deadlines set status = 'cancelled' where case_id <> $1 and kind in ('advocate_response', 'fee_note_6d')`, [w.cases.a1]);
      await first.query(`select public.finish_holiday_recompute(${HOLIDAYS_JSON})`);
      const call = (db: TestDb) => db.as<{ r: Counts }>(SERVER, `select public.run_timers('{0.5,0.9}'::numeric[], $1::timestamptz) as r`, [DUE]);
      const results = await Promise.all([call(first), call(second)]);
      const total = (key: string) => results.reduce((sum, rows) => sum + rows[0]!.r[key]!, 0);
      expect(total('overdue')).toBe(1);
      expect(total('errors')).toBe(0);
      expect(await first.query(`select kind::text as kind, count(*)::int as n from public.timer_events where case_id = $1 group by kind order by kind`, [w.cases.a1]))
        .toEqual([{ kind: 'overdue', n: 1 }, { kind: 'reminder', n: 2 }, { kind: 'suggest_investigate', n: 1 }]);
      // both reminders were past the expiry: skipped, so nothing was queued for the advocate (and a1 has no officer assigned)
      expect(await first.query(`select count(*)::int as n from public.notifications where case_id = $1 and timer_event_id is not null`, [w.cases.a1]))
        .toEqual([{ n: 0 }]);
    } finally {
      await second.close();
      await first.close();
    }
  });
});
