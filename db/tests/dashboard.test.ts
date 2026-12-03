// The Commission dashboard's views (migration 0010) on the made-up dashboard data (seed/dashboard.ts).
//
// Two kinds of check on every number. The first compares a view with the figure worked out from the
// seed spec in plain TypeScript. The second compares it with a different SQL query written here
// against the base tables, so a mistake in a view cannot also be in its check.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TERMINAL_STATUSES } from '../../web/lib/rules/constants';
import { inTransaction } from '../lib/db';
import { PEOPLE } from '../seed/data';
import {
  addDashboardData, DASHBOARD_ADVOCATES, DASHBOARD_CASES, eventsOf, expectedFor, expectedQuarters, quarterStartOf,
} from '../seed/dashboard';
import { DEFAULT_DEMO_DATE } from '../seed/demo-date';
import { rebuildDemo } from '../seed/rebuild';
import { ANON, become, errorOf, SERVER, signedIn, startDb, startEmptyDb, type Caller, type TestDb } from './harness';

const DATE = DEFAULT_DEMO_DATE;
const STAFF = signedIn(PEOPLE.achieng.id);
const VIEWS = [
  'dashboard_backlog', 'dashboard_stage_spans', 'dashboard_money', 'dashboard_ledger_status',
  'dashboard_repeat_advocates', 'dashboard_officer_workload', 'dashboard_ai_decisions', 'dashboard_quarter_totals',
] as const;

const num = (value: unknown) => Number(value);

async function addPeople(db: TestDb): Promise<void> {
  for (const person of Object.values(PEOPLE)) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [person.id, person.email]);
    await db.query('insert into public.users (id, role, full_name, preferred_language) values ($1, $2, $3, $4)',
      [person.id, person.role, person.fullName, person.language]);
  }
}

let db: TestDb;
beforeAll(async () => {
  db = await startDb();
  await inTransaction(db, async () => {
    await addPeople(db);
    await addDashboardData(db, DATE);
  });
}, 120_000);
afterAll(() => db.close());

const read = <T extends Record<string, unknown>>(sql: string, caller: Caller = STAFF) => db.as<T>(caller, sql);

/** Reads as `caller` inside the test's own undone transaction, so rows it just added are visible. */
async function readIn<T extends Record<string, unknown>>(caller: Caller, sql: string, params: unknown[] = []): Promise<T[]> {
  await become(db, caller);
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.run('reset role');
  }
}

describe('the dashboard data', () => {
  it('has 42 made-up cases in every status, made through the same functions the app uses', async () => {
    expect(DASHBOARD_CASES).toHaveLength(42);
    const [row] = await db.query<{ n: number }>('select count(*)::int as n from public.cases');
    expect(row!.n).toBe(DASHBOARD_CASES.length);
    const expected = expectedFor(DATE);
    expect(Object.keys(expected.backlog)).toHaveLength(18);
    expect(Object.values(expected.backlog).every((n) => n > 0)).toBe(true);
    // Each move is in the case's history, so a history the rules refuse could not have been written.
    const [events] = await db.query<{ n: number }>('select count(*)::int as n from public.case_events');
    expect(events!.n).toBe(DASHBOARD_CASES.reduce((sum, spec) => sum + eventsOf(spec, DATE).length, 0));
  });

  it('uses only invented names', async () => {
    const names = await db.query<{ name: string }>(
      `select full_name as name from public.advocates union all select name from public.complainants`);
    for (const { name } of names) expect(name).toMatch(/^(Wakili \w+|Demo Complainant \d\d)$/);
  });
});

describe('backlog', () => {
  it('shows every status with its number of cases, as the spec says', async () => {
    const rows = await read<{ status: string; case_count: number; is_open: boolean }>('select * from public.dashboard_backlog');
    expect(rows).toHaveLength(18);
    expect(Object.fromEntries(rows.map((r) => [r.status, r.case_count]))).toEqual(expectedFor(DATE).backlog);
  });

  it('matches a plain count of the cases', async () => {
    const plain = await db.query<{ status: string; n: number }>('select status, count(*)::int as n from public.cases group by status');
    const rows = await read<{ status: string; case_count: number }>('select * from public.dashboard_backlog');
    for (const { status, n } of plain) expect(rows.find((r) => r.status === status)!.case_count).toBe(n);
    expect(rows.reduce((sum, r) => sum + r.case_count, 0)).toBe(DASHBOARD_CASES.length);
  });

  it('calls a status open unless it is one a case does not leave', async () => {
    const rows = await read<{ status: string; is_open: boolean }>('select * from public.dashboard_backlog');
    for (const row of rows) expect(row.is_open, row.status).toBe(!TERMINAL_STATUSES.includes(row.status as never));
  });

  it('keeps its list of terminal statuses equal to the rules engine', async () => {
    const rows = await db.query<{ status: string }>('select unnest(app.terminal_statuses())::text as status');
    expect(rows.map((r) => r.status).sort()).toEqual([...TERMINAL_STATUSES].sort());
  });
});

describe('time in each stage', () => {
  it('lists every closed stay and every stay still running, as the spec says', async () => {
    const rows = await read<{ status: string; seconds: number | null; left_at: string | null }>(
      'select status, seconds, left_at from public.dashboard_stage_spans');
    const expected = expectedFor(DATE);
    const closed: Record<string, number[]> = {};
    const open: Record<string, number> = {};
    for (const row of rows) {
      if (row.left_at === null) open[row.status] = (open[row.status] ?? 0) + 1;
      else (closed[row.status] ??= []).push(num(row.seconds));
    }
    for (const list of Object.values(closed)) list.sort((a, b) => a - b);
    expect(closed).toEqual(expected.closedStageSeconds);
    expect(open).toEqual(expected.openStages);
  });

  it('matches a different way of finding the next event', async () => {
    const plain = await db.query<{ status: string; total: number; stays: number }>(
      `select e.to_status::text as status,
              sum(extract(epoch from n.at - e.at))::bigint as total, count(*)::int as stays
       from public.case_events e
       cross join lateral (select min(x.at) as at from public.case_events x where x.case_id = e.case_id and x.at > e.at) n
       where n.at is not null and e.to_status <> all (app.terminal_statuses())
       group by e.to_status`);
    const rows = await read<{ status: string; seconds: number }>(
      'select status, sum(seconds)::bigint as seconds from public.dashboard_stage_spans where seconds is not null group by status');
    expect(plain.map((r) => r.status).sort()).toEqual(Object.keys(expectedFor(DATE).closedStageSeconds).sort());
    for (const row of plain) expect(num(rows.find((r) => r.status === row.status)!.seconds), row.status).toBe(num(row.total));
  });

  it('never lists a terminal status as a stage', async () => {
    const rows = await read<{ status: string }>('select distinct status from public.dashboard_stage_spans');
    for (const row of rows) expect(TERMINAL_STATUSES).not.toContain(row.status);
  });
});

describe('money', () => {
  it('shows claimed, admitted, scheduled and recovered cents, as the spec says', async () => {
    const [row] = await read<Record<string, number>>('select * from public.dashboard_money');
    const { money } = expectedFor(DATE);
    expect({
      lineCount: num(row!.line_count), claimedCents: num(row!.claimed_cents), admittedCents: num(row!.admitted_cents),
      scheduledCents: num(row!.scheduled_cents), recoveredCents: num(row!.recovered_cents),
    }).toEqual(money);
    expect(money.claimedCents).toBeGreaterThan(money.admittedCents);
    expect(money.scheduledCents).toBeGreaterThan(money.recoveredCents);
  });

  it('matches plain sums of the ledger lines and the paid instalments', async () => {
    const [plain] = await db.query<Record<string, number>>(
      `select (select sum(amount_cents) from public.ledger_lines)::bigint as claimed,
              (select sum(amount_cents) from public.ledger_lines where status = 'admitted')::bigint
                + (select sum(admitted_cents) from public.ledger_lines where status = 'partly_admitted')::bigint as admitted,
              (select sum(amount_cents) from public.instalments where paid_at is not null)::bigint as recovered`);
    const [row] = await read<Record<string, number>>('select * from public.dashboard_money');
    expect(num(row!.claimed_cents)).toBe(num(plain!.claimed));
    expect(num(row!.admitted_cents)).toBe(num(plain!.admitted));
    expect(num(row!.recovered_cents)).toBe(num(plain!.recovered));
  });

  it('counts each line once, even when it has been answered twice', async () => {
    await db.undo(async () => {
      const [before] = await readIn<Record<string, number>>(STAFF, 'select * from public.dashboard_money');
      const [target] = await db.query<{ id: string; case_id: string; advocate_id: string }>(
        `select l.id, l.case_id, c.advocate_id from public.ledger_lines l join public.cases c on c.id = l.case_id
         where l.status = 'partly_admitted' limit 1`);
      // A second answer on the same line, as a late or corrected reply would add.
      const [response] = await db.query<{ id: string }>(
        `insert into public.advocate_responses (case_id, advocate_id) values ($1, $2) returning id`,
        [target!.case_id, target!.advocate_id]);
      await db.query(
        `insert into public.response_lines (case_id, response_id, ledger_line_id, position, admitted_cents)
         values ($1, $2, $3, 'admit_part', 100)`, [target!.case_id, response!.id, target!.id]);
      const [after] = await readIn<Record<string, number>>(STAFF, 'select * from public.dashboard_money');
      expect(after).toEqual(before);
    });
  });

  it('splits the claim by line status, and the parts add up to the whole', async () => {
    const rows = await read<{ status: string; line_count: number; claimed_cents: number; admitted_cents: number }>(
      'select * from public.dashboard_ledger_status');
    const expected = expectedFor(DATE);
    for (const row of rows) {
      const want = expected.ledgerByStatus[row.status as keyof typeof expected.ledgerByStatus];
      expect({ lines: row.line_count, claimedCents: num(row.claimed_cents), admittedCents: num(row.admitted_cents) }).toEqual(want);
    }
    expect(rows.reduce((sum, r) => sum + num(r.claimed_cents), 0)).toBe(expected.money.claimedCents);
    expect(rows.reduce((sum, r) => sum + num(r.admitted_cents), 0)).toBe(expected.money.admittedCents);
    const disputed = rows.find((r) => r.status === 'disputed')!;
    expect(num(disputed.admitted_cents)).toBe(0);
  });
});

describe('advocates and officers', () => {
  it('lists the advocates with two or more complaints, most first, as the spec says', async () => {
    const rows = await read<{ advocate_id: string; case_count: number; open_case_count: number }>(
      'select * from public.dashboard_repeat_advocates');
    const expected = expectedFor(DATE).repeatAdvocates;
    expect(Object.fromEntries(rows.map((r) => [r.advocate_id, { cases: r.case_count, open: r.open_case_count }]))).toEqual(expected);
    expect(rows.map((r) => r.case_count)).toEqual([...rows.map((r) => r.case_count)].sort((a, b) => b - a));
    expect(Object.keys(expected)).toHaveLength(5);
    // The line is drawn between one case and two, and two cases are enough.
    expect(rows.map((r) => r.advocate_id)).toContain(DASHBOARD_ADVOCATES.kigezo.id);
    expect(rows.map((r) => r.advocate_id)).not.toContain(DASHBOARD_ADVOCATES.pekee.id);
    expect(rows.find((r) => r.advocate_id === DASHBOARD_ADVOCATES.kigezo.id)!.case_count).toBe(2);
  });

  it('matches a plain count by advocate', async () => {
    const plain = await db.query<{ advocate_id: string; n: number }>(
      'select advocate_id, count(*)::int as n from public.cases where advocate_id is not null group by 1 having count(*) > 1');
    const rows = await read<{ advocate_id: string; case_count: number }>('select * from public.dashboard_repeat_advocates');
    expect(rows).toHaveLength(plain.length);
    for (const { advocate_id, n } of plain) expect(rows.find((r) => r.advocate_id === advocate_id)!.case_count).toBe(n);
  });

  it('shows the workload of each officer, and of cases nobody has been given', async () => {
    const rows = await read<{ officer_id: string | null; open_case_count: number; closed_case_count: number }>(
      'select * from public.dashboard_officer_workload');
    const expected = expectedFor(DATE).workload;
    expect(Object.fromEntries(rows.map((r) => [r.officer_id ?? 'unassigned', { open: r.open_case_count, closed: r.closed_case_count }])))
      .toEqual(expected);
    expect(rows.at(-1)!.officer_id).toBeNull();
  });
});

describe('AI decisions', () => {
  it('counts what officers did with each kind of suggestion, as the spec says', async () => {
    const rows = await read<{ kind: string; decisions: number; accepted: number; edited: number; overridden: number }>(
      'select * from public.dashboard_ai_decisions');
    const expected = expectedFor(DATE).aiDecisions;
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect({ decisions: row.decisions, accepted: row.accepted, edited: row.edited, overridden: row.overridden })
        .toEqual(expected[row.kind as keyof typeof expected]);
    }
  });

  it('matches a plain count of the decisions', async () => {
    const [plain] = await db.query<{ n: number; overrides: number }>(
      `select count(*)::int as n, (count(*) filter (where action = 'override'))::int as overrides from public.review_decisions`);
    const rows = await read<{ decisions: number; overridden: number }>('select * from public.dashboard_ai_decisions');
    expect(rows.reduce((sum, r) => sum + r.decisions, 0)).toBe(plain!.n);
    expect(rows.reduce((sum, r) => sum + r.overridden, 0)).toBe(plain!.overrides);
    expect(plain!.overrides).toBeGreaterThan(0);
  });
});

describe('quarter totals', () => {
  type Row = { quarter_start: string; quarter_end: string; received: number; disposed: number; pending_at_end: number;
    claimed_cents: number; admitted_cents: number; recovered_cents: number };
  const quarters = () => read<Row>('select * from public.dashboard_quarter_totals');
  const asDate = (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));

  it('shows each calendar quarter, as the spec says', async () => {
    const rows = await quarters();
    expect(rows.map((r) => ({
      quarterStart: asDate(r.quarter_start), received: r.received, disposed: r.disposed, pendingAtEnd: r.pending_at_end,
      claimedCents: num(r.claimed_cents), admittedCents: num(r.admitted_cents), recoveredCents: num(r.recovered_cents),
    }))).toEqual(expectedQuarters(DATE));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(asDate(rows[0]!.quarter_end)).toBe('2026-06-30');
  });

  it('adds up: every case received once, every terminal case disposed once', async () => {
    const rows = await quarters();
    expect(rows.reduce((sum, r) => sum + r.received, 0)).toBe(DASHBOARD_CASES.length);
    const closedCases = await db.query<{ n: number }>(
      `select count(*)::int as n from public.cases where status = any (app.terminal_statuses())`);
    expect(rows.reduce((sum, r) => sum + r.disposed, 0)).toBe(closedCases[0]!.n);
    expect(rows.reduce((sum, r) => sum + num(r.claimed_cents), 0)).toBe(expectedFor(DATE).money.claimedCents);
    expect(rows.reduce((sum, r) => sum + num(r.recovered_cents), 0)).toBe(expectedFor(DATE).money.recoveredCents);
  });

  it('keeps the pending count honest: last quarter pending + received - disposed', async () => {
    const rows = await quarters();
    let pending = 0;
    for (const row of rows) {
      pending += row.received - row.disposed;
      expect(row.pending_at_end, asDate(row.quarter_start)).toBe(pending);
    }
    const open = await db.query<{ n: number }>(`select count(*)::int as n from public.cases where status <> all (app.terminal_statuses())`);
    expect(rows.at(-1)!.pending_at_end).toBe(open[0]!.n);
  });

  it('puts a complaint in the quarter of its Nairobi date, at midnight Nairobi time', async () => {
    await db.undo(async () => {
      const [complainant] = await db.query<{ id: string }>('select id from public.complainants limit 1');
      const add = (at: string) => db.query(`select * from app.insert_case($1, 'en', 'web', null, null, $2)`, [complainant!.id, at]);
      const before = new Map((await readIn<Row>(STAFF, 'select * from public.dashboard_quarter_totals')).map((r) => [asDate(r.quarter_start), r.received]));
      await add('2026-03-31T20:59:59Z'); // 23:59:59 in Nairobi on 31 March: the first quarter
      await add('2026-03-31T21:00:00Z'); // 00:00:00 in Nairobi on 1 April: the second
      await add('2026-06-30T21:00:00Z'); // 1 July in Nairobi: the third
      await add('2026-12-31T21:00:00Z'); // 1 January 2027 in Nairobi: a new year and a new quarter
      const after = new Map((await readIn<Row>(STAFF, 'select * from public.dashboard_quarter_totals')).map((r) => [asDate(r.quarter_start), r.received]));
      expect(after.get('2026-01-01')).toBe(1);
      expect(after.get('2026-04-01')).toBe((before.get('2026-04-01') ?? 0) + 1);
      expect(after.get('2026-07-01')).toBe((before.get('2026-07-01') ?? 0) + 1);
      expect(after.get('2026-10-01')).toBe(before.get('2026-10-01'));
      expect(after.get('2027-01-01')).toBe(1);
    });
  });

  it('puts any instant in the quarter that the TypeScript helper says', async () => {
    const instants = fc.date({ min: new Date('2025-01-01T00:00:00Z'), max: new Date('2028-12-31T23:59:59Z'), noInvalidDate: true });
    await fc.assert(fc.asyncProperty(instants, async (instant) => {
      await db.undo(async () => {
        const [complainant] = await db.query<{ id: string }>('select id from public.complainants limit 1');
        const at = instant.toISOString();
        const before = new Map((await readIn<Row>(STAFF, 'select * from public.dashboard_quarter_totals')).map((r) => [asDate(r.quarter_start), r.received]));
        await db.query(`select * from app.insert_case($1, 'en', 'web', null, null, $2)`, [complainant!.id, at]);
        const after = await readIn<Row>(STAFF, 'select * from public.dashboard_quarter_totals');
        const changed = after.filter((r) => r.received !== (before.get(asDate(r.quarter_start)) ?? 0));
        expect(changed.map((r) => asDate(r.quarter_start))).toEqual([quarterStartOf(at)]);
      });
    }), { numRuns: 20 });
  }, 120_000);
});

describe('who can read it', () => {
  const STRANGER = signedIn('00000000-0000-4000-8000-000000000099');

  it.each([
    ['an officer', signedIn(PEOPLE.achieng.id)],
    ['a senior officer', signedIn(PEOPLE.kamau.id)],
    ['a commissioner', signedIn(PEOPLE.commissioner.id)],
  ])('shows %s every dashboard', async (_who, caller) => {
    for (const view of VIEWS) {
      const rows = await read(`select * from public.${view}`, caller);
      expect(rows.length, view).toBeGreaterThan(0);
    }
  });

  it.each([
    ['an admin', signedIn(PEOPLE.admin.id)],
    ['a complainant', signedIn(PEOPLE.wanjiku.id)],
    ['someone signed in with no account', STRANGER],
  ])('shows %s nothing', async (_who, caller) => {
    for (const view of VIEWS) expect(await read(`select * from public.${view}`, caller), view).toEqual([]);
  });

  it('refuses anon and the server key, which has no staff session to show', async () => {
    for (const view of VIEWS) {
      expect(await errorOf(read(`select * from public.${view}`, ANON)), view).toContain('permission denied');
      expect(await errorOf(read(`select * from public.${view}`, SERVER)), view).toContain('permission denied');
    }
  });

  it('holds no name, phone number or text: only ids, counts, dates, seconds and cents', async () => {
    const allowed = new Set([
      'status', 'case_count', 'is_open', 'case_id', 'entered_at', 'left_at', 'seconds', 'line_count', 'claimed_cents',
      'admitted_cents', 'scheduled_cents', 'recovered_cents', 'advocate_id', 'open_case_count', 'officer_id',
      'closed_case_count', 'kind', 'decisions', 'accepted', 'edited', 'overridden', 'quarter_start', 'quarter_end',
      'received', 'disposed', 'pending_at_end',
    ]);
    const columns = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and table_name like 'dashboard\\_%'`);
    expect(columns.length).toBeGreaterThan(30);
    for (const { table_name, column_name } of columns) expect(allowed.has(column_name), `${table_name}.${column_name}`).toBe(true);

    const shown = JSON.stringify(await Promise.all(VIEWS.map((view) => read(`select * from public.${view}`))));
    const secrets = [
      ...Object.values(DASHBOARD_ADVOCATES).flatMap((a) => [a.fullName, a.firm, a.admissionNo]),
      ...Object.values(PEOPLE).map((p) => p.fullName), 'Demo Complainant',
    ];
    for (const secret of secrets) expect(shown).not.toContain(secret);
  });
});

describe('the export log', () => {
  const newExport = `insert into public.report_exports (report, as_of, row_count) values ('money', '${DATE}', 1) returning id, created_by`;

  it('lets staff add a row in their own name, and the audit log records it', async () => {
    for (const person of [PEOPLE.achieng, PEOPLE.kamau, PEOPLE.commissioner]) {
      await db.undo(async () => {
        await become(db, signedIn(person.id));
        const [row] = await db.query<{ id: string; created_by: string }>(newExport);
        await db.run('reset role');
        expect(row!.created_by).toBe(person.id);
        const audit = await db.query<{ action: string; actor_id: string }>(
          `select action, actor_id from public.audit_log where entity = 'report_exports' and entity_id = $1`, [row!.id]);
        expect(audit).toEqual([{ action: 'insert', actor_id: person.id }]);
      });
    }
  });

  it('refuses everyone else, and a row in someone else\'s name', async () => {
    for (const caller of [signedIn(PEOPLE.admin.id), signedIn(PEOPLE.wanjiku.id), ANON, SERVER]) {
      expect(await errorOf(db.tryAs(caller, newExport)), JSON.stringify(caller)).toMatch(/permission denied|row-level security/);
    }
    const forged = `insert into public.report_exports (created_by, report, as_of, row_count) values ('${PEOPLE.kamau.id}', 'money', '${DATE}', 1)`;
    expect(await errorOf(db.tryAs(STAFF, forged))).toContain('permission denied');
  });

  it('shows the log to staff only', async () => {
    for (const person of [PEOPLE.achieng, PEOPLE.kamau, PEOPLE.commissioner]) {
      await db.undo(async () => {
        await db.query(`insert into public.report_exports (created_by, report, as_of, row_count) values ($1, 'backlog', $2, 3)`, [person.id, DATE]);
        expect((await readIn(signedIn(person.id), 'select id from public.report_exports')).length).toBe(1);
        expect(await readIn(signedIn(PEOPLE.admin.id), 'select id from public.report_exports')).toEqual([]);
        expect(await readIn(signedIn(PEOPLE.wanjiku.id), 'select id from public.report_exports')).toEqual([]);
      });
    }
  });

  it('can only be added to: no update, no delete, no truncate, not even by the owner', async () => {
    await db.undo(async () => {
      await db.query(`insert into public.report_exports (report, as_of, row_count) values ('money', $1, 1)`, [DATE]);
      // A refused statement aborts the transaction, so each one runs under a savepoint.
      for (const sql of ['update public.report_exports set row_count = 9', 'delete from public.report_exports', 'truncate public.report_exports']) {
        await db.run('savepoint attempt');
        expect(await errorOf(db.query(sql)), sql).toContain('append_only');
        await db.run('rollback to savepoint attempt');
      }
    });
  });

  it('refuses a report it does not know and a negative count', async () => {
    const bad = (report: string, count: number) =>
      db.tryAs(STAFF, `insert into public.report_exports (report, as_of, row_count) values ('${report}', '${DATE}', ${count})`);
    expect(await errorOf(bad('everything', 1))).toContain('violates check constraint');
    expect(await errorOf(bad('money', -1))).toContain('violates check constraint');
  });
});

describe('with no cases at all', () => {
  let empty: TestDb;
  beforeAll(async () => {
    empty = await startDb();
    await inTransaction(empty, () => addPeople(empty));
  }, 120_000);
  afterAll(() => empty.close());

  it('shows zeros, and no rate to divide by', async () => {
    const as = <T extends Record<string, unknown>>(view: string) => empty.as<T>(STAFF, `select * from public.${view}`);
    expect((await as<{ case_count: number }>('dashboard_backlog')).every((r) => r.case_count === 0)).toBe(true);
    const [money] = await as('dashboard_money');
    expect(Object.values(money!).map(num)).toEqual([0, 0, 0, 0, 0]);
    const ai = await as<{ decisions: number }>('dashboard_ai_decisions');
    expect(ai).toHaveLength(4);
    expect(ai.every((r) => r.decisions === 0)).toBe(true);
    for (const view of ['dashboard_stage_spans', 'dashboard_repeat_advocates', 'dashboard_officer_workload', 'dashboard_quarter_totals']) {
      expect(await as(view), view).toEqual([]);
    }
  });
});

describe('the seed option', () => {
  it('adds the dashboard cases only when asked, and leaves the default seed as it was', async () => {
    const seeded = await startEmptyDb();
    try {
      for (const person of Object.values(PEOPLE)) {
        await seeded.query('insert into auth.users (id, email) values ($1, $2)', [person.id, person.email]);
      }
      const count = async () => (await seeded.query<{ n: number }>('select count(*)::int as n from public.cases'))[0]!.n;
      const plain = await inTransaction(seeded, () => rebuildDemo(seeded, DATE));
      expect(plain.dashboardCases).toBe(0);
      expect(await count()).toBe(1);

      const more = await inTransaction(seeded, () => rebuildDemo(seeded, DATE, { dashboard: true }));
      expect(more.dashboardCases).toBe(DASHBOARD_CASES.length);
      expect(await count()).toBe(1 + DASHBOARD_CASES.length);
    } finally {
      await seeded.close();
    }
  }, 180_000);
});
