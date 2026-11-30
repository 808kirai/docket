// Row-level security: what each role can read and write, checked on every table.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RULES_VERSION } from '../../web/lib/rules/constants';
import { deadlineExpiresAt } from '../../web/lib/rules/index';
import { buildWorld, STRANGER, USERS, type World } from './fixture';
import { ANON, errorOf, SERVER, signedIn, startDb, type Caller, type TestDb } from './harness';

let db: TestDb;
let world: World;
let totals: Record<string, number>;
beforeAll(async () => {
  db = await startDb();
  world = await buildWorld(db);
  totals = {};
  const tables = await db.query<{ name: string }>(`select tablename as name from pg_tables where schemaname = 'public' order by 1`);
  for (const { name } of tables) totals[name] = await countAs(null, name);
});
afterAll(() => db.close());

async function countAs(caller: Caller | null, table: string): Promise<number> {
  const sql = `select count(*)::int as n from public.${table}`;
  const rows = caller ? await db.tryAs<{ n: number }>(caller, sql) : await db.query<{ n: number }>(sql);
  return rows[0]!.n;
}

describe('reading: rows each role sees, every table', () => {
  // A table left out of a list must show no rows at all.
  const VISIBLE: [string, string, Record<string, number>][] = [
    ['complainant A, one case', USERS.complainantA, {
      users: 1, complainants: 1, cases: 1, help_forms: 1, documents: 1, extracted_transactions: 1, money_movements: 1,
      ledger_lines: 1, settlements: 1, instalments: 1, notifications: 1, public_holidays: 1,
    }],
    ['complainant B, two cases', USERS.complainantB, {
      users: 1, complainants: 1, cases: 2, help_forms: 2, documents: 2, extracted_transactions: 2, money_movements: 2,
      ledger_lines: 2, settlements: 2, instalments: 2, notifications: 2, public_holidays: 1,
    }],
    ['advocate X, answer called for', USERS.advocateX, {
      users: 1, advocates: 1, cases: 1, documents: 1, ledger_lines: 1, advocate_responses: 1, response_lines: 1,
      deadlines: 1, settlements: 1, instalments: 1, notifications: 1, public_holidays: 1,
    }],
    ['advocate Y, one of two cases not open to them yet', USERS.advocateY, {
      users: 1, advocates: 1, cases: 1, documents: 1, ledger_lines: 1, advocate_responses: 1, response_lines: 1,
      deadlines: 1, settlements: 1, instalments: 1, notifications: 1, public_holidays: 1,
    }],
    ['signed in with no role', STRANGER, { public_holidays: 1 }],
  ];

  it.each(VISIBLE)('%s', async (_who, id, visible) => {
    for (const table of Object.keys(totals)) expect(await countAs(signedIn(id), table), table).toBe(visible[table] ?? 0);
  });

  it('officers see every case file but not the audit log', async () => {
    for (const table of Object.keys(totals)) {
      expect(await countAs(signedIn(USERS.officer), table), table).toBe(table === 'audit_log' ? 0 : totals[table]);
    }
  });

  it('senior officers and commissioners see everything', async () => {
    for (const id of [USERS.senior, USERS.commissioner]) {
      for (const table of Object.keys(totals)) expect(await countAs(signedIn(id), table), table).toBe(totals[table]);
    }
  });

  it('an admin sees accounts, holidays and the audit log, and no case files', async () => {
    const open = ['users', 'public_holidays', 'audit_log'];
    for (const table of Object.keys(totals)) {
      expect(await countAs(signedIn(USERS.admin), table), table).toBe(open.includes(table) ? totals[table] : 0);
    }
  });

  it('anon is refused on every table', async () => {
    for (const table of Object.keys(totals)) expect(await errorOf(countAs(ANON, table)), table).toContain('permission denied');
  });

  it('the fixture fills every table, so a zero above means "hidden"', () => {
    for (const [table, n] of Object.entries(totals)) expect(n, table).toBeGreaterThan(0);
  });
});

describe('one complainant cannot read another', () => {
  it("a complainant cannot read another complainant's case, by id or by reference", async () => {
    const [b1] = await db.query<{ file_ref: string }>('select file_ref from public.cases where id = $1', [world.cases.b1]);
    const A = signedIn(USERS.complainantA);
    expect(await db.tryAs(A, 'select id from public.cases where id = $1', [world.cases.b1])).toEqual([]);
    expect(await db.tryAs(A, 'select id from public.cases where file_ref = $1', [b1!.file_ref])).toEqual([]);
    expect(await db.tryAs(A, 'select id from public.cases')).toEqual([{ id: world.cases.a1 }]);
  });

  it('every row with a case_id that a party can read belongs to their own case', async () => {
    const own: [string, string[]][] = [
      [USERS.complainantA, [world.cases.a1]], [USERS.complainantB, [world.cases.b1, world.cases.b2]],
      [USERS.advocateX, [world.cases.a1]], [USERS.advocateY, [world.cases.b2]],
    ];
    const tables = await db.query<{ name: string }>(
      `select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'case_id'`);
    for (const [id, cases] of own) {
      for (const { name } of tables) {
        const rows = await db.tryAs<{ case_id: string }>(signedIn(id), `select distinct case_id from public.${name}`);
        for (const row of rows) expect(cases, name).toContain(row.case_id);
      }
    }
  });

  it("an advocate never sees the complainant's name, phone or ID number", async () => {
    expect(await db.tryAs(signedIn(USERS.advocateX), 'select name, phone from public.complainants')).toEqual([]);
  });

  it('the PIN hash and the encrypted ID number are closed to everyone signed in', async () => {
    for (const id of Object.values(USERS)) {
      expect(await errorOf(db.tryAs(signedIn(id), 'select tracking_pin_hash from public.cases'))).toContain('permission denied');
      expect(await errorOf(db.tryAs(signedIn(id), 'select id_number_encrypted from public.complainants'))).toContain('permission denied');
    }
  });

  it('a case moved to a new complainant or advocate moves out of sight', async () => {
    await db.undo(async () => {
      await db.query('update public.cases set advocate_id = $2 where id = $1', [world.cases.a1, world.advocates.y]);
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: USERS.advocateX })]);
      await db.run('set local role authenticated');
      expect(await db.query('select id from public.cases')).toEqual([]);
    });
  });
});

describe('writing', () => {
  // Only officers write case files and only admins write holidays. Everyone else changes no row anywhere.
  it.each([
    ['complainant', USERS.complainantA], ['advocate', USERS.advocateX], ['commissioner', USERS.commissioner],
    ['admin', USERS.admin], ['no role', STRANGER],
  ])('%s updates nothing', async (_who, id) => {
    const columns = await db.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.column_privileges
       where table_schema = 'public' and grantee = 'authenticated' and privilege_type = 'UPDATE'`);
    expect(columns.length).toBeGreaterThan(40);
    for (const { table_name, column_name } of columns) {
      const rows = await db.tryAs(signedIn(id), `update public.${table_name} set ${column_name} = ${column_name} returning id`);
      const allowed = id === USERS.admin && table_name === 'public_holidays';
      expect(rows.length, `${table_name}.${column_name}`).toBe(allowed ? 1 : 0);
    }
  });

  const inserts = (): [string, string, unknown[]][] => [
    ['ledger_lines', `insert into public.ledger_lines (case_id, description, amount_cents, source_ref) values ($1, 'x', 1, 'manual')`, [world.cases.a1]],
    ['money_movements', `insert into public.money_movements (case_id, direction, amount_cents, occurred_on, source_ref, entered_by)
      values ($1, 'client_to_advocate', 1, '2026-11-02', 'manual', auth.uid())`, [world.cases.a1]],
    ['deadlines', `insert into public.deadlines (case_id, kind, due_at) values ($1, 'reminder', now())`, [world.cases.a1]],
    ['drafts', `insert into public.drafts (case_id, kind, body) values ($1, 'summary', 'x')`, [world.cases.a1]],
    ['documents', `insert into public.documents (case_id, uploader_role, storage_path, sha256)
      values ($1, app_role, 'x', repeat('a', 64))`.replace('app_role', `(select role from public.users where id = auth.uid())`), [world.cases.a1]],
    ['review_decisions', `insert into public.review_decisions (suggestion_id, officer_id, action) values ($1, auth.uid(), 'accept')`, [world.suggestionId]],
    ['advocates', `insert into public.advocates (full_name) values ($1)`, ['x']],
    ['verification_records', `insert into public.verification_records (case_id, query, adapter, result) values ($1, '{}', 'mock', '{}')`, [world.cases.a1]],
    ['settlements', `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'x', 1, now())`, [world.cases.a1]],
    ['instalments', `insert into public.instalments (settlement_id, due_at, amount_cents)
      values ((select id from public.settlements limit 1), now(), $1)`, [1]],
  ];

  it('officers can add to a case file', async () => {
    for (const id of [USERS.officer, USERS.senior]) {
      for (const [table, sql, params] of inserts()) {
        expect(await db.tryAs(signedIn(id), `${sql} returning id`, params), table).toHaveLength(1);
      }
    }
  });

  it('nobody else can', async () => {
    for (const id of [USERS.complainantA, USERS.advocateX, USERS.commissioner, USERS.admin]) {
      for (const [table, sql, params] of inserts()) {
        expect(await errorOf(db.tryAs(signedIn(id), sql, params)), table).toMatch(/^42501 /);
      }
    }
    for (const [table, sql, params] of inserts()) expect(await errorOf(db.tryAs(ANON, sql, params)), table).toMatch(/^42501 /);
  });

  it('only an admin adds holidays', async () => {
    const sql = `insert into public.public_holidays (date, name, kind) values ('2027-01-01', 'x', 'fixed') returning id`;
    expect(await db.tryAs(signedIn(USERS.admin), sql)).toHaveLength(1);
    for (const id of [USERS.officer, USERS.senior, USERS.commissioner, USERS.complainantA]) {
      expect(await errorOf(db.tryAs(signedIn(id), sql))).toMatch(/^42501 /);
    }
  });

  it('an officer cannot record an admission: that is the advocate\'s answer', async () => {
    for (const set of [`status = 'admitted'`, 'admitted_cents = 1', `not_admitted_reason = 'other'`]) {
      expect(await errorOf(db.tryAs(signedIn(USERS.officer), `update public.ledger_lines set ${set}`))).toContain('permission denied');
    }
    expect(await errorOf(db.tryAs(signedIn(USERS.officer),
      `insert into public.ledger_lines (case_id, description, amount_cents, source_ref, status) values ($1, 'x', 1, 'manual', 'admitted')`,
      [world.cases.a1]))).toContain('permission denied');
  });

  it('nobody can change their own role', async () => {
    for (const id of Object.values(USERS)) {
      expect(await errorOf(db.tryAs(signedIn(id), `update public.users set role = 'senior_officer' where id = auth.uid()`)))
        .toContain('permission denied');
    }
  });

  it('what a signed-in user adds carries their own name', async () => {
    const rows = await db.tryAs(signedIn(USERS.officer),
      `insert into public.ledger_lines (case_id, description, amount_cents, source_ref) values ($1, 'x', 1, 'manual') returning created_by`,
      [world.cases.a1]);
    expect(rows).toEqual([{ created_by: USERS.officer }]);
    expect(await errorOf(db.tryAs(signedIn(USERS.officer),
      `insert into public.ledger_lines (case_id, description, amount_cents, source_ref, created_by) values ($1, 'x', 1, 'manual', $2)`,
      [world.cases.a1, USERS.senior]))).toContain('permission denied');
  });

  it('the server can save a complaint, but not move, approve or verify', async () => {
    expect(await db.tryAs(SERVER, `insert into public.complainants (name) values ('x') returning id`)).toHaveLength(1);
    expect(await db.tryAs(SERVER, `update public.ledger_lines set status = 'admitted' where id = $1 returning id`, [world.ledgerLineA1])).toHaveLength(1);
    for (const sql of [
      `update public.cases set status = 'ihadr'`,
      `update public.drafts set approved_by_1 = '${USERS.officer}'`,
      `update public.drafts set status = 'approved'`,
      `update public.advocates set verified_by_officer_id = '${USERS.officer}', verified_at = now()`,
      `update public.verification_records set officer_confirmed = true, confirmed_by = '${USERS.officer}', confirmed_at = now()`,
      `insert into public.review_decisions (suggestion_id, officer_id, action) values ('${world.suggestionId}', '${USERS.officer}', 'accept')`,
    ]) expect(await errorOf(db.tryAs(SERVER, sql)), sql).toContain('permission denied');
  });
});

describe('a decision carries the name of the officer who made it (G1)', () => {
  it('an officer signs as themselves, never as someone else', async () => {
    const decide = `insert into public.review_decisions (suggestion_id, officer_id, action) values ($1, $2, 'accept') returning officer_id`;
    expect(await db.tryAs(signedIn(USERS.officer), decide, [world.suggestionId, USERS.officer])).toHaveLength(1);
    expect(await errorOf(db.tryAs(signedIn(USERS.officer), decide, [world.suggestionId, USERS.senior]))).toBe('42501 named_officer_only');

    const verify = 'update public.advocates set verified_by_officer_id = $1, verified_at = now() where id = $2 returning id';
    expect(await db.tryAs(signedIn(USERS.officer), verify, [USERS.officer, world.advocates.x])).toHaveLength(1);
    expect(await errorOf(db.tryAs(signedIn(USERS.officer), verify, [USERS.senior, world.advocates.x]))).toBe('42501 named_officer_only');
  });

  it('holds even if the server is granted the column by mistake', async () => {
    expect(await errorOf(db.undo(async () => {
      await db.run('grant update on public.drafts to service_role; set local role service_role');
      await db.query('update public.drafts set approved_by_1 = $1', [USERS.officer]);
    }))).toBe('42501 named_officer_only');
  });

  it('needs two different officers before a draft is approved', async () => {
    const attempt = (one: string | null, two: string | null) => errorOf(db.undo(async () => {
      await db.query(`update public.drafts set approved_by_1 = $1, approved_by_2 = $2, status = 'approved'`, [one, two]);
      throw new Error('accepted');
    }));
    expect(await attempt(null, null)).toMatch(/^23514 /);
    expect(await attempt(USERS.officer, null)).toMatch(/^23514 /);
    expect(await attempt(null, USERS.officer)).toMatch(/^23514 /);
    expect(await attempt(USERS.officer, USERS.officer)).toMatch(/^23514 /);
    expect(await attempt(USERS.officer, USERS.senior)).toBe('accepted');
  });

  it('R22: an order must record its rules version, other drafts need not', async () => {
    const draft = (kind: string, version: string | null) => db.undo(() => db.query(
      `insert into public.drafts (case_id, kind, body, version, rules_version) values ($1, $2::public.draft_kind, 'x', 9, $3)`,
      [world.cases.a1, kind, version]));
    for (const kind of ['fee_note_order', 'surrender_order', 'compensation_rec']) {
      expect(await errorOf(draft(kind, null)), kind).toMatch(/^23514 /);
      await draft(kind, RULES_VERSION);
    }
    for (const kind of ['call_for_answer', 'referral', 'summary']) await draft(kind, null);
  });

  it('M8: an override needs a written reason', async () => {
    const decide = (action: string, reason: string | null) => db.tryAs(signedIn(USERS.officer),
      `insert into public.review_decisions (suggestion_id, officer_id, action, reason) values ($1, $2, $3::public.review_action, $4)`,
      [world.suggestionId, USERS.officer, action, reason]);
    for (const reason of [null, '', ' \n\t']) expect(await errorOf(decide('override', reason))).toMatch(/^23514 /);
    await decide('override', 'The complainant wants the money surrendered now.');
    await decide('accept', null);
  });
});

describe('what a case file may hold', () => {
  it('Q10: a suit number or status needs a filed suit, and "not asked yet" is not "no"', async () => {
    const set = (sql: string) => db.undo(() => db.query(`update public.cases set ${sql} where id = '${world.cases.a1}'`));
    for (const status of ['pending', 'withdrawn', 'decided', 'unknown']) {
      await set(`civil_suit_filed = true, civil_suit_status = '${status}', civil_suit_case_no = 'E1/2026'`);
      expect(await errorOf(set(`civil_suit_filed = false, civil_suit_status = '${status}'`))).toMatch(/^23514 /);
      expect(await errorOf(set(`civil_suit_filed = null, civil_suit_status = '${status}'`))).toMatch(/^23514 /);
    }
    expect(await errorOf(set(`civil_suit_filed = true, civil_suit_status = 'settled'`))).toMatch(/^23514 /);
    expect(await db.query('select civil_suit_filed from public.cases where id = $1', [world.cases.a1])).toEqual([{ civil_suit_filed: null }]);
  });

  it('Fix 1: a money movement is always positive, and an answer fits its position', async () => {
    for (const amount of [0, -1]) {
      expect(await errorOf(db.undo(() => db.query(
        `insert into public.money_movements (case_id, direction, amount_cents, occurred_on, source_ref)
         values ($1, 'client_to_advocate', $2, '2026-11-02', 'manual')`, [world.cases.a1, amount])))).toMatch(/^23514 /);
    }
    const answer = (position: string, admitted: number | null) => db.undo(() => db.query(
      `update public.response_lines set position = $1::public.response_position, admitted_cents = $2`, [position, admitted]));
    for (const [position, admitted] of [['admit_part', null], ['admit_part', 0], ['dispute', 1]] as const) {
      expect(await errorOf(answer(position, admitted))).toMatch(/^23514 /);
    }
    for (const [position, admitted] of [['admit', null], ['admit', 5], ['admit_part', 5], ['dispute', null], ['dispute', 0]] as const) {
      await answer(position, admitted);
    }
  });

  it('R03: an answer deadline keeps what is needed to work it out again', async () => {
    const insert = (startsOn: string | null, days: number | null) => db.undo(() => db.query(
      `insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at)
       values ($1, 'advocate_response', $2, $3, '2026-12-14', $4)`, [world.cases.a1, startsOn, days, deadlineExpiresAt('2026-12-14')]));
    await insert('2026-11-30', 10);
    expect(await errorOf(insert(null, 10))).toMatch(/^23514 /);
    expect(await errorOf(insert('2026-11-30', null))).toMatch(/^23514 /);
    expect(await errorOf(insert('2026-11-30', 0))).toMatch(/^23514 /);
  });
});
