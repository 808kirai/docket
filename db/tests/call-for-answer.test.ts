// 0026: the officer calls for the advocate's answer (route 53_4_cd), and the answer deadline is made in the same
// transaction (R03 v1.6: the answer period starts when the officer chooses route 53_4_cd). The start day follows the
// demo clock. The working days are the officer's; the limit (60) is an app setting, copied in the database.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_SETTINGS } from '../../web/lib/config/app-settings';
import { deadlineExpiresAt } from '../../web/lib/rules/index';
import { RULES_VERSION } from '../../web/lib/rules/constants';
import { firstLastDay } from '../../web/lib/timers/schedule';
import type { Holiday } from '../../web/lib/timers/types';
import { inTransaction } from '../lib/db';
import { buildWorld, forceStatus, USERS, type World } from './fixture';
import { ANON, become, errorOf, SERVER, signedIn, startDb, type Caller, type TestDb } from './harness';

let db: TestDb;
let world: World;
beforeAll(async () => { db = await startDb(); world = await buildWorld(db); });
afterAll(() => db.close());

const OFFICER = signedIn(USERS.officer);
const SENIOR = signedIn(USERS.senior);
const REASON = 'The advocate is asked to answer the complaint.';

/** A new case at `status`. `nested`: already inside a transaction (db.undo), so no transaction of its own. */
async function freshCase(status: string, nested = false): Promise<string> {
  const [row] = await db.query<{ case_id: string }>(
    `select case_id from app.insert_case($1, 'en', 'web', 'advocate', 'Wakili Sampuli', now())`, [world.complainants.a]);
  const caseId = row!.case_id;
  await db.query('update public.cases set advocate_id = $2, assigned_officer_id = $3 where id = $1', [caseId, world.advocates.x, USERS.officer]);
  if (nested) await forceStatus(db, caseId, status);
  else await inTransaction(db, () => forceStatus(db, caseId, status));
  return caseId;
}

const callAs = (caller: Caller, caseId: string, workingDays: number | null = 10) => db.as<{ s: string }>(caller,
  'select public.call_for_answer($1, $2, $3, $4)::text as s', [caseId, REASON, RULES_VERSION, workingDays]);
const statusOf = async (caseId: string) =>
  (await db.query<{ s: string }>('select status::text as s from public.cases where id = $1', [caseId]))[0]!.s;
const deadlinesOf = (caseId: string) => db.query<{ kind: string; starts_on: string; working_days: number | null; last_day: string; due_at: Date | string; served_at: unknown; rule_ref: string; status: string; created_by: string | null }>(
  `select kind::text as kind, starts_on::text as starts_on, working_days, last_day::text as last_day, due_at, served_at, rule_ref,
          status::text as status, created_by from public.deadlines where case_id = $1 order by created_at`, [caseId]);
const eventsOf = async (caseId: string) => (await db.query<{ n: number }>('select count(*)::int as n from public.case_events where case_id = $1', [caseId]))[0]!.n;
const nairobiToday = async () => (await db.query<{ d: string }>(`select (app.clock_now() at time zone 'Africa/Nairobi')::date::text as d`))[0]!.d;
const holidays = async (): Promise<Holiday[]> => (await db.query<{ date: string; kind: Holiday['kind']; announced_on: string | null }>(
  'select date::text as date, kind::text as kind, announced_on::text as announced_on from public.public_holidays'))
  .map((h) => ({ date: h.date, kind: h.kind, announcedOn: h.announced_on }));
const iso = (value: Date | string) => new Date(value).toISOString();

describe('an officer calls for an answer, and the deadline is made with it', () => {
  it('from preliminary_enquiry: the case awaits the advocate, with one R03 deadline from today in Nairobi', async () => {
    const c = await freshCase('preliminary_enquiry');
    expect(await callAs(OFFICER, c, 10)).toEqual([{ s: 'awaiting_advocate' }]);
    expect(await statusOf(c)).toBe('awaiting_advocate');
    const today = await nairobiToday();
    const rows = await deadlinesOf(c);
    expect(rows).toHaveLength(1);
    const last = firstLastDay('advocate_response', today, 10, await holidays());
    expect(rows[0]).toMatchObject({ kind: 'advocate_response', starts_on: today, working_days: 10, last_day: last, rule_ref: 'R03', status: 'open', created_by: USERS.officer });
    expect(iso(rows[0]!.due_at)).toBe(deadlineExpiresAt(last));
    expect(rows[0]!.served_at).not.toBeNull();
    const [event] = await db.query<{ route: string; rules_version: string; actor_id: string; reason: string }>(
      `select route::text as route, rules_version, actor_id, reason from public.case_events where case_id = $1 and to_status = 'awaiting_advocate'`, [c]);
    expect(event).toEqual({ route: '53_4_cd', rules_version: RULES_VERSION, actor_id: USERS.officer, reason: REASON });
  });

  it('from ihadr, by a senior officer, with the officer\'s own period', async () => {
    const c = await freshCase('ihadr');
    expect(await callAs(SENIOR, c, 25)).toEqual([{ s: 'awaiting_advocate' }]);
    const today = await nairobiToday();
    expect(await deadlinesOf(c)).toMatchObject([{ working_days: 25, starts_on: today, last_day: firstLastDay('advocate_response', today, 25, await holidays()) }]);
  });

  it('the period counts the holidays that exist: a fixed holiday inside it moves the last day later', async () => {
    await db.undo(async () => {
      const today = await nairobiToday();
      const without = firstLastDay('advocate_response', today, 5, await holidays());
      // a holiday on the next weekday after today that is not one already
      let day = today;
      for (;;) {
        day = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
        const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
        if (weekday !== 0 && weekday !== 6 && !(await holidays()).some((h) => h.date === day)) break;
      }
      await db.query(`insert into public.public_holidays (date, name, kind) values ($1, 'Test holiday', 'fixed')`, [day]);
      const c = await freshCase('preliminary_enquiry', true);
      await become(db, OFFICER);
      await db.query('select public.call_for_answer($1, $2, $3, 5)', [c, REASON, RULES_VERSION]);
      await db.run('reset role');
      const [row] = await deadlinesOf(c);
      expect(row!.last_day > without).toBe(true);
      expect(row!.last_day).toBe(firstLastDay('advocate_response', today, 5, await holidays()));
    });
  });
});

describe('who may call for an answer', () => {
  for (const [name, caller] of [
    ['a complainant', signedIn(USERS.complainantA)], ['the advocate', signedIn(USERS.advocateX)],
    ['a commissioner', signedIn(USERS.commissioner)], ['an admin', signedIn(USERS.admin)],
  ] as const) {
    it(`${name} is refused with R02_OFFICER_REQUIRED (42501), and nothing changes`, async () => {
      const c = await freshCase('preliminary_enquiry');
      expect(await errorOf(callAs(caller, c))).toBe('42501 R02_OFFICER_REQUIRED');
      expect(await statusOf(c)).toBe('preliminary_enquiry');
      expect(await deadlinesOf(c)).toEqual([]);
    });
  }

  it('the anonymous key and the server key cannot call it at all (42501)', async () => {
    const c = await freshCase('preliminary_enquiry');
    expect(await errorOf(callAs(ANON, c))).toMatch(/^42501 /);
    expect(await errorOf(callAs(SERVER, c))).toMatch(/^42501 /);
    expect(await deadlinesOf(c)).toEqual([]);
  });
});

describe('the working days', () => {
  it('none, below 1, or above the app setting\'s limit is refused with working_days_invalid (22023), and nothing changes', async () => {
    const c = await freshCase('preliminary_enquiry');
    for (const bad of [null, 0, -5, APP_SETTINGS.maxAnswerWorkingDays + 1, 1000]) {
      expect(await errorOf(callAs(OFFICER, c, bad)), String(bad)).toBe('22023 working_days_invalid');
    }
    expect(await statusOf(c)).toBe('preliminary_enquiry');
    expect(await deadlinesOf(c)).toEqual([]);
    expect(await eventsOf(c)).toBe(1);
  });

  it('exactly the limit is accepted', async () => {
    const c = await freshCase('preliminary_enquiry');
    expect(await callAs(OFFICER, c, APP_SETTINGS.maxAnswerWorkingDays)).toEqual([{ s: 'awaiting_advocate' }]);
    expect(await deadlinesOf(c)).toMatchObject([{ working_days: 60 }]);
  });

  it('the database limit is the app setting (APP_SETTINGS.maxAnswerWorkingDays), not a separate number', async () => {
    const [row] = await db.query<{ v: number }>('select app.max_answer_working_days() as v');
    expect(Number(row!.v)).toBe(APP_SETTINGS.maxAnswerWorkingDays);
  });
});

describe('refusals leave everything as it was', () => {
  it('a second call while the answer period is open is refused with answer_deadline_open: no status move, no second deadline', async () => {
    const c = await freshCase('preliminary_enquiry');
    await callAs(OFFICER, c);
    const events = await eventsOf(c);
    expect(await errorOf(callAs(OFFICER, c))).toContain('answer_deadline_open');
    expect(await deadlinesOf(c)).toHaveLength(1);
    expect(await eventsOf(c)).toBe(events);
  });

  it('an open answer deadline already on the case refuses the call even from a status that allows it', async () => {
    const c = await freshCase('ihadr');
    await db.query(
      `insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at) values ($1, 'advocate_response', '2026-11-30', 10, '2026-12-14', $2)`,
      [c, deadlineExpiresAt('2026-12-14')]);
    const events = await eventsOf(c);
    expect(await errorOf(callAs(OFFICER, c))).toContain('answer_deadline_open');
    expect(await statusOf(c)).toBe('ihadr');
    expect(await deadlinesOf(c)).toHaveLength(1);
    expect(await eventsOf(c)).toBe(events);
  });

  it('an answer deadline that is met or overdue does not block a new call', async () => {
    const c = await freshCase('ihadr');
    await db.query(
      `insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at, status) values ($1, 'advocate_response', '2026-11-30', 10, '2026-12-14', $2, 'overdue')`,
      [c, deadlineExpiresAt('2026-12-14')]);
    expect(await callAs(OFFICER, c)).toEqual([{ s: 'awaiting_advocate' }]);
    expect((await deadlinesOf(c)).map((d) => d.status)).toEqual(['overdue', 'open']);
  });

  for (const status of ['received', 'awaiting_advocate', 'ledger_review', 'closed_recovered']) {
    it(`from ${status} the move is refused by transition_case, and no deadline is made`, async () => {
      const c = await freshCase(status);
      const events = await eventsOf(c);
      expect(await errorOf(callAs(OFFICER, c))).toMatch(/move_not_allowed|route_mismatch/);
      expect(await statusOf(c)).toBe(status);
      expect(await deadlinesOf(c)).toEqual([]);
      expect(await eventsOf(c)).toBe(events);
    });
  }

  it('a case that does not exist is refused', async () => {
    expect(await errorOf(callAs(OFFICER, '00000000-0000-4000-8000-00000000abcd'))).toContain('case_not_found');
  });
});

describe('the demo clock', () => {
  it('the answer period starts on the demo clock\'s day, not the real one', async () => {
    await db.undo(async () => {
      await db.query('update public.timer_state set demo_clock_enabled = true, demo_offset_days = 9');
      const [real] = await db.query<{ d: string }>(`select (now() at time zone 'Africa/Nairobi')::date::text as d`);
      const today = await nairobiToday();
      expect(today).toBe(new Date(Date.parse(`${real!.d}T00:00:00Z`) + 9 * 86_400_000).toISOString().slice(0, 10));
      const c = await freshCase('preliminary_enquiry', true);
      await become(db, OFFICER);
      await db.query('select public.call_for_answer($1, $2, $3, 10)', [c, REASON, RULES_VERSION]);
      await db.run('reset role');
      expect(await deadlinesOf(c)).toMatchObject([{ starts_on: today, last_day: firstLastDay('advocate_response', today, 10, await holidays()) }]);
    });
  });

  it('after the officer skips the clock past the last day, run_timers marks the case overdue', async () => {
    await db.undo(async () => {
      await db.query('update public.timer_state set demo_clock_enabled = true, demo_offset_days = 0');
      const c = await freshCase('preliminary_enquiry', true);
      await become(db, OFFICER);
      await db.query('select public.call_for_answer($1, $2, $3, 1)', [c, REASON, RULES_VERSION]);
      await db.run('reset role');
      const [row] = await deadlinesOf(c);
      const days = Math.ceil((Date.parse(iso(row!.due_at)) - Date.now()) / 86_400_000) + 1;

      await become(db, SERVER);
      await db.query(`select public.finish_holiday_recompute((select coalesce(jsonb_agg(jsonb_build_object('date', date, 'kind', kind, 'announced_on', announced_on)), '[]'::jsonb) from public.public_holidays))`);
      await db.query(`select public.run_timers('{0.5,0.9}'::numeric[], null)`);
      await db.run('reset role');
      expect(await statusOf(c)).toBe('awaiting_advocate'); // not yet

      await become(db, OFFICER);
      await db.query('select public.skip_demo_clock($1)', [days]);
      await db.run('reset role');
      await become(db, SERVER);
      await db.query(`select public.run_timers('{0.5,0.9}'::numeric[], null)`);
      await db.run('reset role');
      expect(await statusOf(c)).toBe('overdue');
      expect(await deadlinesOf(c)).toMatchObject([{ status: 'overdue' }]);
      const kinds = (await db.query<{ k: string }>(`select kind::text as k from public.timer_events where case_id = $1 order by kind::text`, [c])).map((e) => e.k);
      expect(kinds).toContain('overdue');
      expect(kinds).toContain('suggest_investigate');
    });
  });
});
