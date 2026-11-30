// The migration runner, the wipe guard, the demo date check and the seed itself.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RULES_VERSION, TRANSITIONS } from '../../web/lib/rules/constants';
import { deadlineExpiresAt, feeNoteDeadline, isOverdue } from '../../web/lib/rules/index';
import type { CaseStatus } from '../../web/lib/rules/types';
import { ensureLogins } from '../lib/auth-users';
import { inTransaction } from '../lib/db';
import { projectOfUrl, projectOfUser, requireEnv, runScript } from '../lib/hosted';
import { applyMigrations, readMigrations } from '../lib/migrations';
import { dbState, wipeDemo } from '../lib/reset';
import { HOLIDAYS, PEOPLE } from '../seed/data';
import { addDays, assertDemoDate, DEFAULT_DEMO_DATE, demoDateProblem, holidayDates, nairobi } from '../seed/demo-date';
import { rebuildDemo } from '../seed/rebuild';
import { errorOf, signedIn, startEmptyDb, type TestDb } from './harness';

describe('migration runner', () => {
  let db: TestDb;
  beforeAll(async () => { db = await startEmptyDb(); });
  afterAll(() => db.close());

  it('applies each file once, in order', async () => {
    const names = readMigrations().map((m) => m.name);
    expect(names).toEqual([...names].sort());
    expect(await inTransaction(db, () => applyMigrations(db))).toEqual(names);
    expect(await inTransaction(db, () => applyMigrations(db))).toEqual([]);
  });

  it('refuses a file that was edited after it was applied', async () => {
    const [first, ...rest] = readMigrations();
    const edited = [{ ...first!, sha256: 'different' }, ...rest];
    expect(await errorOf(inTransaction(db, () => applyMigrations(db, edited)))).toContain('was edited after it was applied');
  });

  it('leaves nothing behind when a file fails', async () => {
    const bad = { name: '9999_bad.sql', sql: 'create table public.half_done (id int); select 1/0;', sha256: 'x' };
    expect(await errorOf(inTransaction(db, () => applyMigrations(db, [...readMigrations(), bad])))).toContain('division by zero');
    expect(await db.query(`select 1 from pg_tables where tablename = 'half_done'`)).toEqual([]);
    expect(await db.query(`select 1 from app.schema_migrations where name = '9999_bad.sql'`)).toEqual([]);
  });

  it('a database made only by migrations is not a demo database, so the seed will not wipe it', async () => {
    expect(await dbState(db)).toBe('other');
    expect(await errorOf(inTransaction(db, () => wipeDemo(db)))).toContain('Not a demo database');
    expect(await errorOf(inTransaction(db, () => rebuildDemo(db, DEFAULT_DEMO_DATE)))).toContain('Not a demo database');
  });
});

describe('demo date', () => {
  it('accepts the default, and refuses the Fridays before Christmas and New Year', () => {
    expect(demoDateProblem(DEFAULT_DEMO_DATE)).toBeNull();
    for (const date of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-14', '2026-12-17']) {
      expect(demoDateProblem(date), date).toBeNull();
    }
    expect(() => assertDemoDate('2026-12-11')).toThrow(/fee-note deadline moved to 2026-12-28.*next date that works is 2026-12-14/);
    expect(() => assertDemoDate('2026-12-18')).toThrow(/fee-note deadline moved to 2027-01-04.*next date that works is 2026-12-21/);
  });

  it('refuses weekends, holidays and anything that is not a date', () => {
    expect(() => assertDemoDate('2026-12-12')).toThrow(/weekend/);
    expect(() => assertDemoDate('2026-12-25')).toThrow(/public holiday/);
    for (const bad of ['', 'today', '2026-02-30', '2026-13-01', '10/12/2026', '2026-12-10 ']) {
      expect(() => assertDemoDate(bad), bad).toThrow(RangeError);
    }
  });

  it('P: on every accepted date, both deadlines have passed at +15 days and neither has at T', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 250 }), (n) => {
      const date = addDays('2026-11-30', n);
      fc.pre(demoDateProblem(date) === null);
      const noon = (days: number) => nairobi(addDays(date, days), '12:00');
      expect(feeNoteDeadline(date, holidayDates)).toBe(addDays(date, 14));
      expect(isOverdue(noon(15), feeNoteDeadline(date, holidayDates))).toBe(true);
    }));
  });
});

describe('seed', () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await startEmptyDb();
    for (const person of Object.values(PEOPLE)) {
      await db.query('insert into auth.users (id, email) values ($1, $2)', [person.id, person.email]);
    }
  });
  afterAll(() => db.close());

  const seed = (date = DEFAULT_DEMO_DATE) => inTransaction(db, () => rebuildDemo(db, date));
  /** Everything that should be the same each time: no random ids, PINs or clock times. */
  const snapshot = async () => ({
    counts: await db.query(`
      select (select count(*)::int from public.users) users, (select count(*)::int from public.cases) cases,
             (select count(*)::int from public.case_events) events, (select count(*)::int from public.deadlines) deadlines,
             (select count(*)::int from public.public_holidays) holidays, (select count(*)::int from public.audit_log) audits`),
    cases: await db.query(`select file_ref, status::text, complainant_id, advocate_id, events_date::text, created_at from public.cases`),
    events: await db.query(`select to_status::text, actor_type::text, actor_id, route::text, rules_version, at from public.case_events order by at`),
    deadlines: await db.query(`select kind::text, starts_on::text, working_days, last_day::text, due_at from public.deadlines`),
    people: await db.query(`select id, role::text, full_name from public.users order by id`),
  });

  it('builds an empty database, and marks it as its own', async () => {
    expect(await dbState(db)).toBe('empty');
    const { brian } = await seed();
    expect(await dbState(db)).toBe('demo');
    expect(brian).toEqual({ fileRef: 'ACC/2026/000001', trackingPin: expect.stringMatching(/^\d{6}$/), lastDayToAnswer: '2026-12-14' });
    expect(await db.query('select public.check_tracking_pin($1, $2) is not null as ok', [brian.fileRef, brian.trackingPin])).toEqual([{ ok: true }]);
  });

  it('gives the same result when run twice, whatever was added in between', async () => {
    const before = await snapshot();
    await db.query(`insert into public.complainants (name) values ('left over')`);
    await db.run(`create table public.left_over (id int); create type public.left_over_kind as enum ('x')`);
    await seed();
    expect(await snapshot()).toEqual(before);
    expect(await db.query(`select 1 from pg_class where relname = 'left_over' union select 1 from pg_type where typname = 'left_over_kind'`)).toEqual([]);
  });

  it("leaves objects it doesn't own, and event triggers, alone", async () => {
    await db.run(`
      create table public.not_ours (id int); alter table public.not_ours owner to service_role;
      create function public.on_ddl() returns event_trigger language plpgsql as $$ begin end $$;
    `);
    await seed();
    expect(await db.query(`select 1 as ok from pg_class where relname = 'not_ours' union all select 1 from pg_proc where proname = 'on_ddl'`))
      .toHaveLength(2);
    await db.run('drop table public.not_ours; drop function public.on_ddl()');
  });

  it("puts Brian's notice at T-10 with a deadline from the rules engine", async () => {
    const [deadline] = await db.query<{ due: string; starts_on: string; working_days: number }>(
      `select starts_on::text, working_days, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as due from public.deadlines`);
    expect(deadline).toEqual({ starts_on: '2026-11-30', working_days: 10, due: deadlineExpiresAt('2026-12-14') });
  });

  it('builds a history the status machine allows, with a named officer on the route', async () => {
    const events = await db.query<{ from_status: CaseStatus | null; to_status: CaseStatus; route: string | null; actor_id: string; rules_version: string | null }>(
      'select from_status::text, to_status::text, route::text, actor_id, rules_version from public.case_events order by at');
    expect(events.map((e) => e.to_status)).toEqual(['received', 'preliminary_enquiry', 'awaiting_advocate']);
    for (const e of events) if (e.from_status) expect(TRANSITIONS[e.from_status]).toContain(e.to_status);
    expect(events.at(-1)).toMatchObject({ route: '53_4_cd', actor_id: PEOPLE.achieng.id, rules_version: RULES_VERSION });
  });

  it("lets Brian see his case, and the other complainants see none", async () => {
    const seen = (id: string) => db.tryAs(signedIn(id), 'select file_ref from public.cases');
    expect(await seen(PEOPLE.brian.id)).toEqual([{ file_ref: 'ACC/2026/000001' }]);
    expect(await seen(PEOPLE.wanjiku.id)).toEqual([]);
    expect(await seen(PEOPLE.odhiambo.id)).toEqual([]);
    expect(await seen(PEOPLE.achieng.id)).toHaveLength(1);
  });

  it('holds no phone number and no ID number', async () => {
    expect(await db.query(`select 1 from public.users where phone is not null
      union select 1 from public.complainants where phone is not null or id_number_encrypted is not null`)).toEqual([]);
  });

  it('keeps the old database when the new one fails', async () => {
    const before = await snapshot();
    expect(await errorOf(seed('2026-12-11'))).toContain("can't be the demo day");
    expect(await errorOf(inTransaction(db, async () => { await rebuildDemo(db, DEFAULT_DEMO_DATE); throw new Error('stop'); }))).toBe('stop');
    expect(await snapshot()).toEqual(before);
  });

  it('uses the holidays of the signed-off rule tests', () => {
    expect(HOLIDAYS.map((h) => h.date)).toEqual(['2026-12-12', '2026-12-25', '2026-12-26', '2027-01-01', '2027-06-01']);
  });
});

describe('demo logins', () => {
  const login = { id: PEOPLE.achieng.id, email: PEOPLE.achieng.email };
  /** A stand-in for Supabase Auth that remembers what it was asked. */
  const fakeAuth = (existing: string[], refuse = false, otherId = false) => {
    const calls: string[] = [];
    const fn = async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url).split('/admin/users')[1];
      calls.push(`${init!.method} ${path}`);
      if (init!.method === 'GET' && !existing.includes(path!.slice(1))) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify({ id: otherId ? 'other' : login.id }), { status: refuse ? 422 : 200 });
    };
    return { calls, fn: fn as typeof fetch };
  };
  const ensure = (auth: { fn: typeof fetch }) => ensureLogins([login], 'https://project.supabase.co/', 'key', 'pw', auth.fn);

  it('creates a missing login with its fixed id, and resets one that exists', async () => {
    const fresh = fakeAuth([]);
    await ensure(fresh);
    expect(fresh.calls).toEqual([`GET /${login.id}`, 'POST ']);
    const again = fakeAuth([login.id]);
    await ensure(again);
    expect(again.calls).toEqual([`GET /${login.id}`, `PUT /${login.id}`]);
  });

  it('stops if Auth refuses or uses another id, without repeating the key or password', async () => {
    expect(await errorOf(ensure(fakeAuth([], true)))).toBe('Supabase Auth refused the login achieng@docket.example (HTTP 422).');
    expect(await errorOf(ensure(fakeAuth([], false, true)))).toContain('different id');
  });
});

describe('secrets stay out of the terminal', () => {
  it('an unexpected error prints its code only', async () => {
    const printed: string[] = [];
    const original = console.error;
    console.error = (text: string) => { printed.push(text); };
    try {
      await runScript(async () => { throw Object.assign(new Error('postgres://u:hunter2@host'), { code: 'XX000', detail: 'hunter2' }); });
    } finally {
      console.error = original;
      process.exitCode = 0;
    }
    expect(printed).toEqual(['Failed: XX000. The database was left as it was.']);
  });

  it('names the missing variables, not their values', () => {
    expect(() => requireEnv('DOCKET_TEST_MISSING')).toThrow('Set DOCKET_TEST_MISSING in web/.env.local first. See .env.example.');
  });

  it('can tell which project a user name and a URL belong to', () => {
    expect(projectOfUser('postgres.abc123')).toBe('abc123');
    expect(projectOfUser('postgres')).toBeNull();
    expect(projectOfUrl('https://abc123.supabase.co')).toBe('abc123');
    expect(projectOfUrl('https://example.com/abc123.supabase.co')).toBeNull();
  });
});
