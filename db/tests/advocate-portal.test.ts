// WP10: the advocate's magic-link portal. A link is for one case; an answer settles every open line at
// once, through one function; silence admits nothing; a late answer is accepted and marked late; and the
// status moves only through transition_case(). The token never reaches the database, only its hash.
import fc from 'fast-check';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyAnswer, type Answer } from '../../web/lib/ledger/lines';
import { ledgerSummary } from '../../web/lib/ledger/summary';
import type { LineRow } from '../../web/lib/ledger/types';
import { CASE_STATUSES, RULES_VERSION } from '../../web/lib/rules/constants';
import { deadlineExpiresAt, isOverdue } from '../../web/lib/rules/index';
import { forceStatus } from './fixture';
import { ANON, become, errorOf, SERVER, SERVER_URL, signedIn, startDb, type TestDb } from './harness';

// ---------- a small made-up world, built by the tests themselves ----------

let db: TestDb;
const ids = { officer: randomUUID(), commissioner: randomUUID(), admin: randomUUID(), advocateUser: randomUUID(), complainantUser: randomUUID() };
let complainant: string;
let advocateA: string;
let advocateB: string;

const LAST_DAY_FAR = '2099-12-31'; // the answer period has not ended
const LAST_DAY_PAST = '2020-01-01'; // the answer period ended long ago

const arrayLiteral = (items: readonly string[]) => `{${items.join(',')}}`;
const tokenOf = () => randomBytes(32).toString('base64url');
const hashOf = (token: string) => createHmac('sha256', 'test-secret-not-real').update(token).digest('hex');

interface Scenario {
  caseId: string;
  advocateId: string;
  lines: { id: string; amount: number }[];
  /** Documents the advocate uploaded to this case. */
  docs: string[];
  /** A document the complainant uploaded to this case. */
  complainantDoc: string;
  lastDay: string;
}

interface Options {
  advocate?: string;
  amounts?: number[];
  lastDay?: string | null;
  /** The case's status when the answer arrives. */
  status?: 'awaiting_advocate' | 'overdue';
}

const sha = () => randomBytes(32).toString('hex');

/** Builds a case against an advocate that is waiting for an answer. Works inside or outside a transaction. */
async function makeCase(options: Options = {}): Promise<Scenario> {
  const { advocate = advocateA, amounts = [100_000, 250_000, 400_000], lastDay = LAST_DAY_FAR, status = 'awaiting_advocate' } = options;
  const [created] = await db.query<{ case_id: string }>(
    `select case_id from app.insert_case($1, 'en', 'web', 'advocate', 'Wakili Sampuli', now())`, [complainant]);
  const caseId = created!.case_id;
  await db.query('update public.cases set advocate_id = $2 where id = $1', [caseId, advocate]);
  await db.query(`select app.apply_transition($1, 'preliminary_enquiry', 'officer', $2, null, null, null, now())`, [caseId, ids.officer]);
  await db.query(`select app.apply_transition($1, 'awaiting_advocate', 'officer', $2, null, '53_4_cd', $3, now())`,
    [caseId, ids.officer, RULES_VERSION]);
  if (status === 'overdue') {
    await db.query(`select app.apply_transition($1, 'overdue', 'system', null, null, null, null, now())`, [caseId]);
  }
  const lines: Scenario['lines'] = [];
  for (const [i, amount] of amounts.entries()) {
    const [row] = await db.query<{ id: string }>(
      `insert into public.ledger_lines (case_id, description, amount_cents, source_ref) values ($1, $2, $3, $4) returning id`,
      [caseId, `Payment ${i + 1}`, amount, `manual:test-${i}`]);
    lines.push({ id: row!.id, amount });
  }
  if (lastDay !== null) {
    await db.query(
      `insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at, status)
       values ($1, 'advocate_response', '2026-11-30', 10, $2, $3, $4)`,
      [caseId, lastDay, deadlineExpiresAt(lastDay), status === 'overdue' ? 'overdue' : 'open']);
  }
  const doc = async (role: string) => (await db.query<{ id: string }>(
    `insert into public.documents (case_id, uploader_role, storage_path, sha256) values ($1, $2, 'evidence/test', $3) returning id`,
    [caseId, role, sha()]))[0]!.id;
  return { caseId, advocateId: advocate, lines, docs: [await doc('advocate'), await doc('advocate')], complainantDoc: await doc('complainant'), lastDay: lastDay ?? LAST_DAY_FAR };
}

interface Link { token: string; hash: string; id: string }

/** A link as the server issues it: through the one insert the server key is allowed. */
async function issue(s: Scenario, hours = 72): Promise<Link> {
  const token = tokenOf();
  const hash = hashOf(token);
  const [row] = await db.as<{ id: string }>(SERVER,
    `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at) values ($1, $2, $3, $4) returning id`,
    [s.caseId, s.advocateId, hash, new Date(Date.now() + hours * 3_600_000).toISOString()]);
  return { token, hash, id: row!.id };
}

/** A link written by the owner, for states the server cannot make (already expired, already used). */
async function issueRaw(s: Scenario, columns: Record<string, unknown>): Promise<Link> {
  const token = tokenOf();
  const hash = hashOf(token);
  const all = { case_id: s.caseId, advocate_id: s.advocateId, token_hash: hash, expires_at: new Date(Date.now() + 72 * 3_600_000).toISOString(), ...columns };
  const names = Object.keys(all);
  const [row] = await db.query<{ id: string }>(
    `insert into public.advocate_links (${names.join(', ')}) values (${names.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(all));
  return { token, hash, id: row!.id };
}

type Position = 'admit' | 'admit_part' | 'dispute';
interface LineAnswer {
  ledger_line_id: string;
  position: Position | string;
  admitted_cents?: unknown;
  reason_code?: string | null;
  reason?: string | null;
  evidence_doc_id?: string | null;
}
const admit = (id: string): LineAnswer => ({ ledger_line_id: id, position: 'admit' });
const part = (id: string, cents: number, code = 'fees_claimed'): LineAnswer =>
  ({ ledger_line_id: id, position: 'admit_part', admitted_cents: cents, reason_code: code });
const dispute = (id: string, code = 'never_received', reason?: string): LineAnswer =>
  ({ ledger_line_id: id, position: 'dispute', reason_code: code, ...(reason ? { reason } : {}) });
/** The usual answer: admit the first line, admit part of the second, dispute the third. */
const usual = (s: Scenario): LineAnswer[] => [admit(s.lines[0]!.id), part(s.lines[1]!.id, 100_000), dispute(s.lines[2]!.id)];

interface Result { response_id: string; late: boolean; replayed: boolean }
interface Extra { submissionId?: string; statement?: string | null; docs?: string[] }
const CALL = 'select public.submit_advocate_response($1, $2::uuid, $3, $4::jsonb, $5::uuid[]) as r';
const argsOf = (hash: string, lines: unknown, extra: Extra = {}) =>
  [hash, extra.submissionId ?? randomUUID(), extra.statement ?? null, JSON.stringify(lines), arrayLiteral(extra.docs ?? [])];
const submit = async (link: Link, lines: unknown, extra?: Extra) =>
  (await db.as<{ r: Result }>(SERVER, CALL, argsOf(link.hash, lines, extra)))[0]!.r;
const refused = (link: Link, lines: unknown, extra?: Extra) => errorOf(db.tryAs(SERVER, CALL, argsOf(link.hash, lines, extra)));

const num = (value: unknown) => Number(value);

async function ledgerOf(caseId: string) {
  return (await db.query<LineRow & Record<string, unknown>>(
    `select id, case_id, transaction_id, description, amount_cents, status, admitted_cents, not_admitted_reason, source_ref
     from public.ledger_lines where case_id = $1 order by description`, [caseId]))
    .map((row) => ({ ...row, amount_cents: num(row.amount_cents), admitted_cents: row.admitted_cents === null ? null : num(row.admitted_cents) }));
}
const statusOf = async (caseId: string) => (await db.query<{ status: string }>('select status::text as status from public.cases where id = $1', [caseId]))[0]!.status;
const deadlineStatus = async (caseId: string) => (await db.query<{ status: string }>(
  `select status::text as status from public.deadlines where case_id = $1 and kind = 'advocate_response'`, [caseId]))[0]?.status;
const counts = async (caseId: string) => (await db.query<{ responses: number; lines: number; docs: number; events: number }>(
  `select (select count(*) from public.advocate_responses where case_id = $1)::int as responses,
          (select count(*) from public.response_lines where case_id = $1)::int as lines,
          (select count(*) from public.response_documents where case_id = $1)::int as docs,
          (select count(*) from public.case_events where case_id = $1)::int as events`, [caseId]))[0]!;
const linkRow = async (id: string) => (await db.query<{ used_at: string | null; revoked_at: string | null; response_id: string | null }>(
  'select used_at::text, revoked_at::text, response_id from public.advocate_links where id = $1', [id]))[0]!;

beforeAll(async () => {
  db = await startDb();
  for (const [name, role] of [['officer', 'officer'], ['commissioner', 'commissioner'], ['admin', 'admin'], ['advocateUser', 'advocate'], ['complainantUser', 'complainant']] as const) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [ids[name], `${name}@docket.example`]);
    await db.query('insert into public.users (id, role, full_name) values ($1, $2, $3)', [ids[name], role, `Demo ${name}`]);
  }
  complainant = (await db.query<{ id: string }>(`insert into public.complainants (name) values ('Demo Complainant') returning id`))[0]!.id;
  advocateA = (await db.query<{ id: string }>(
    `insert into public.advocates (user_id, full_name, admission_no) values ($1, 'Wakili Sampuli', 'DEMO/PORTAL/A') returning id`, [ids.advocateUser]))[0]!.id;
  advocateB = (await db.query<{ id: string }>(
    `insert into public.advocates (full_name, admission_no) values ('Wakili Dhahiri', 'DEMO/PORTAL/B') returning id`))[0]!.id;
});
afterAll(() => db.close());

// ---------- the links ----------

describe('issuing a link', () => {
  it('lets the server insert a link, and stores only the hash', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const [row] = await db.query<Record<string, unknown>>('select * from public.advocate_links where id = $1', [link.id]);
    expect(row!.token_hash).toBe(link.hash);
    expect(row!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.values(row!).some((v) => v === link.token)).toBe(false);
    expect(row).toMatchObject({ case_id: s.caseId, advocate_id: s.advocateId, used_at: null, revoked_at: null, response_id: null, submission_id: null, created_by: null });
  });

  it('keeps the hash out of the audit log, and still records that a link was made', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const rows = await db.query<{ after: unknown; action: string }>(
      `select after, action from public.audit_log where entity = 'advocate_links' and entity_id = $1`, [link.id]);
    expect(rows.map((r) => r.action)).toEqual(['insert']);
    expect(JSON.stringify(rows[0]!.after)).toContain('[masked]');
    expect(JSON.stringify(rows[0]!.after)).not.toContain(link.hash);
  });

  it('refuses a link for an advocate who is not the case\'s advocate', async () => {
    const s = await makeCase();
    const message = await errorOf(db.tryAs(SERVER,
      `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour')`,
      [s.caseId, advocateB, hashOf(tokenOf())]));
    expect(message).toBe('23514 link_advocate_mismatch');
  });

  it('refuses a hash that is not 64 hex digits, and an expiry that is not after the link was made', async () => {
    const s = await makeCase();
    for (const bad of ['', 'abc', 'G'.repeat(64), 'A'.repeat(64), hashOf('x') + '0']) {
      expect(await errorOf(db.tryAs(SERVER,
        `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour')`,
        [s.caseId, s.advocateId, bad])), bad).toContain('advocate_links_token_hash_check');
    }
    expect(await errorOf(db.tryAs(SERVER,
      `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at) values ($1, $2, $3, now())`,
      [s.caseId, s.advocateId, hashOf(tokenOf())]))).toContain('advocate_links_check');
  });

  it('revokes the older unused links of the case when a new one is issued, and leaves a used link alone', async () => {
    const s = await makeCase();
    const first = await issue(s);
    const second = await issue(s);
    expect((await linkRow(first.id)).revoked_at).not.toBeNull();
    expect((await linkRow(second.id)).revoked_at).toBeNull();
    const other = await makeCase();
    const otherLink = await issue(other);
    expect((await linkRow(otherLink.id)).revoked_at).toBeNull();

    await submit(second, usual(s));
    const third = await issue(s);
    expect((await linkRow(second.id)).revoked_at).toBeNull(); // used, so it stays as it was
    expect((await linkRow(third.id)).revoked_at).toBeNull();
  });

  it('refuses a refused link: a revoked link cannot be used', async () => {
    const s = await makeCase();
    const first = await issue(s);
    await issue(s);
    expect(await refused(first, usual(s))).toBe('P0001 link_revoked');
  });
});

describe('who can touch the link tables', () => {
  it('lets only staff read links and the documents of an answer', async () => {
    const s = await makeCase();
    const link = await issue(s);
    await submit(link, usual(s), { docs: [s.docs[0]!] });
    for (const table of ['advocate_links', 'response_documents']) {
      for (const who of [ids.officer, ids.commissioner]) {
        expect((await db.as<{ n: number }>(signedIn(who), `select count(*)::int as n from public.${table}`))[0]!.n, `${table} ${who}`).toBeGreaterThan(0);
      }
      for (const who of [ids.admin, ids.advocateUser, ids.complainantUser, randomUUID()]) {
        expect((await db.as<{ n: number }>(signedIn(who), `select count(*)::int as n from public.${table}`))[0]!.n, `${table} ${who}`).toBe(0);
      }
      expect(await errorOf(db.tryAs(ANON, `select 1 from public.${table}`))).toContain('permission denied');
      expect((await db.as<{ n: number }>(SERVER, `select count(*)::int as n from public.${table}`))[0]!.n).toBeGreaterThan(0);
    }
  });

  it('lets nobody but the server issue a link: not an officer, not an advocate, not anonymous', async () => {
    const s = await makeCase();
    for (const caller of [signedIn(ids.officer), signedIn(ids.advocateUser), signedIn(ids.admin), ANON]) {
      expect(await errorOf(db.tryAs(caller,
        `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour')`,
        [s.caseId, s.advocateId, hashOf(tokenOf())])), caller.role).toContain('permission denied');
    }
  });

  it('lets the server write only the four columns of a new link, and change nothing afterwards', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const insertWith = [s.caseId, s.advocateId, hashOf(tokenOf())];
    for (const [sql, params] of [
      [`insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at, used_at) values ($1, $2, $3, now() + interval '1 hour', now())`, insertWith],
      [`update public.advocate_links set revoked_at = now() where id = $1`, [link.id]],
      [`update public.advocate_links set expires_at = now() + interval '99 years' where id = $1`, [link.id]],
      [`delete from public.advocate_links where id = $1`, [link.id]],
    ] as const) {
      expect(await errorOf(db.tryAs(SERVER, sql, [...params])), sql).toContain('permission denied');
    }
  });

  it('only lets the function be called by the server', async () => {
    const s = await makeCase();
    const link = await issue(s);
    for (const caller of [ANON, signedIn(ids.officer), signedIn(ids.advocateUser), signedIn(ids.commissioner)]) {
      expect(await errorOf(db.tryAs(caller, CALL, argsOf(link.hash, usual(s)))), caller.role).toContain('permission denied');
    }
    expect((await db.query(`select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'submit_advocate_response' and p.prosecdef`))).toHaveLength(1);
  });
});

describe('a link row cannot be rewritten', () => {
  it('changes only its four marks, each once, even for the owner', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const attempts = [
      `update public.advocate_links set token_hash = '${'a'.repeat(64)}' where id = $1`,
      `update public.advocate_links set case_id = '${randomUUID()}' where id = $1`,
      `update public.advocate_links set expires_at = expires_at + interval '1 day' where id = $1`,
      `delete from public.advocate_links where id = $1`,
      `truncate public.advocate_links`,
    ];
    for (const sql of attempts) {
      expect(await errorOf(db.undo(() => db.query(sql, sql.includes('$1') ? [link.id] : []))), sql).toBe('42501 append_only');
    }
    await db.query('update public.advocate_links set revoked_at = now() where id = $1', [link.id]);
    expect(await errorOf(db.undo(() => db.query(`update public.advocate_links set revoked_at = null where id = $1`, [link.id])))).toBe('42501 append_only');
    expect(await errorOf(db.undo(() => db.query(`update public.advocate_links set revoked_at = now() + interval '1 day' where id = $1`, [link.id])))).toBe('42501 append_only');
  });

  it('refuses to mark a link used with half of the marks, or to clear them', async () => {
    const s = await makeCase();
    const link = await issue(s);
    expect(await errorOf(db.undo(() => db.query('update public.advocate_links set used_at = now() where id = $1', [link.id])))).toContain('advocate_links_check');
    await submit(link, usual(s));
    expect(await errorOf(db.undo(() => db.query('update public.advocate_links set used_at = null, response_id = null, submission_id = null where id = $1', [link.id])))).toBe('42501 append_only');
  });
});

describe('the documents of an answer belong to its case', () => {
  it('refuses a document of another case, and an answer of another case', async () => {
    const mine = await makeCase();
    const theirs = await makeCase();
    const link = await issue(mine);
    const { response_id: response } = await submit(link, usual(mine));
    await db.query('insert into public.response_documents (case_id, response_id, document_id) values ($1, $2, $3)', [mine.caseId, response, mine.docs[0]]);
    expect(await errorOf(db.undo(() => db.query(
      'insert into public.response_documents (case_id, response_id, document_id) values ($1, $2, $3)', [mine.caseId, response, theirs.docs[0]]))))
      .toContain('response_documents_document_id_case_id_fkey');
    expect(await errorOf(db.undo(() => db.query(
      'insert into public.response_documents (case_id, response_id, document_id) values ($1, $2, $3)', [theirs.caseId, response, theirs.docs[0]]))))
      .toContain('response_documents_response_id_case_id_fkey');
    expect(await errorOf(db.undo(() => db.query(
      'insert into public.response_documents (case_id, response_id, document_id) values ($1, $2, $3)', [mine.caseId, response, mine.docs[0]]))))
      .toContain('response_documents_response_id_document_id_key');
  });

  it('can only be added to', async () => {
    const s = await makeCase();
    await submit(await issue(s), usual(s), { docs: [s.docs[0]!] });
    for (const sql of [`update public.response_documents set created_by = null`, 'delete from public.response_documents', 'truncate public.response_documents']) {
      expect(await errorOf(db.undo(() => db.query(sql))), sql).toBe('42501 append_only');
    }
  });
});

// ---------- the answer ----------

describe('an answer that settles every line', () => {
  it('admits 2 lines (one in part) and disputes 1: the ledger, the history and the link all follow', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const result = await submit(link, usual(s), { statement: 'We hold part of this for fees.', docs: [s.docs[0]!] });
    expect(result).toMatchObject({ late: false, replayed: false });

    expect(await ledgerOf(s.caseId)).toMatchObject([
      { status: 'admitted', admitted_cents: 100_000, not_admitted_reason: null },
      { status: 'partly_admitted', admitted_cents: 100_000, not_admitted_reason: 'fees_claimed' },
      { status: 'disputed', admitted_cents: 0, not_admitted_reason: 'never_received' },
    ]);
    // R07: the surrender amount is the admitted parts only.
    const summary = ledgerSummary([], await ledgerOf(s.caseId));
    expect(summary.claim.admittedCents).toBe(100_000 + 100_000);
    expect(summary.undisputedCents).toBe(200_000);

    const [response] = await db.query<Record<string, unknown>>('select * from public.advocate_responses where id = $1', [result.response_id]);
    expect(response).toMatchObject({ case_id: s.caseId, advocate_id: advocateA, late: false, statement: 'We hold part of this for fees.' });
    expect(await db.query(`select position::text as position, admitted_cents, reason_code from public.response_lines where response_id = $1 order by position`, [result.response_id]))
      .toEqual([
        { position: 'admit', admitted_cents: null, reason_code: null },
        { position: 'admit_part', admitted_cents: 100_000, reason_code: 'fees_claimed' },
        { position: 'dispute', admitted_cents: 0, reason_code: 'never_received' },
      ]);
    expect(await db.query('select document_id from public.response_documents where response_id = $1', [result.response_id])).toEqual([{ document_id: s.docs[0] }]);

    expect(await statusOf(s.caseId)).toBe('advocate_responded');
    expect(await deadlineStatus(s.caseId)).toBe('met');
    expect(await linkRow(link.id)).toMatchObject({ response_id: result.response_id });
    expect((await linkRow(link.id)).used_at).not.toBeNull();
  });

  it('moves the case as the system actor and names the link in the event, never the token or its hash', async () => {
    const s = await makeCase();
    const link = await issue(s);
    await submit(link, usual(s));
    const events = await db.query<Record<string, unknown>>(
      `select from_status::text as from_status, to_status::text as to_status, actor_type::text as actor_type, actor_id, reason, route
       from public.case_events where case_id = $1 and to_status = 'advocate_responded'`, [s.caseId]);
    expect(events).toEqual([{ from_status: 'awaiting_advocate', to_status: 'advocate_responded', actor_type: 'system', actor_id: null, reason: `advocate_link:${link.id}`, route: null }]);
    const everything = JSON.stringify(await db.query('select * from public.case_events where case_id = $1', [s.caseId]))
      + JSON.stringify(await db.query('select before, after from public.audit_log where case_id = $1', [s.caseId]));
    expect(everything).not.toContain(link.token);
    expect(everything).not.toContain(link.hash);
  });

  it('is audit-logged: the answer, each line, the ledger lines, the link and the status', async () => {
    const s = await makeCase();
    const link = await issue(s);
    await submit(link, usual(s), { statement: 'PII-statement', docs: [s.docs[0]!] });
    const audited = await db.query<{ entity: string; action: string }>(
      `select entity, action from public.audit_log where case_id = $1 order by created_at`, [s.caseId]);
    const has = (entity: string, action: string) => audited.some((a) => a.entity === entity && a.action === action);
    expect(has('advocate_responses', 'insert')).toBe(true);
    expect(has('response_lines', 'insert')).toBe(true);
    expect(has('response_documents', 'insert')).toBe(true);
    expect(has('ledger_lines', 'update')).toBe(true);
    expect(has('advocate_links', 'update')).toBe(true);
    expect(has('cases', 'update')).toBe(true);
    expect(has('deadlines', 'update')).toBe(true);
    const text = JSON.stringify(await db.query('select before, after from public.audit_log where case_id = $1', [s.caseId]));
    expect(text).not.toContain('PII-statement'); // the statement is masked like every free text
  });

  it('answers lines that were marked unanswered, and leaves lines that are already answered alone', async () => {
    const s = await makeCase({ amounts: [100_000, 200_000, 300_000] });
    await db.query(`update public.ledger_lines set status = 'unanswered', admitted_cents = null where id = $1`, [s.lines[0]!.id]);
    await db.query(`update public.ledger_lines set status = 'admitted', admitted_cents = amount_cents where id = $1`, [s.lines[2]!.id]);
    const link = await issue(s);
    await submit(link, [admit(s.lines[0]!.id), dispute(s.lines[1]!.id)]);
    expect((await ledgerOf(s.caseId)).map((l) => l.status)).toEqual(['admitted', 'disputed', 'admitted']);
  });

  it('refuses an answer when no line is open', async () => {
    const s = await makeCase({ amounts: [100_000, 200_000] });
    await db.query(`update public.ledger_lines set status = 'admitted', admitted_cents = amount_cents where case_id = $1`, [s.caseId]);
    const link = await issue(s);
    expect(await refused(link, [admit(s.lines[0]!.id)])).toBe('P0001 nothing_to_answer');
    expect(await refused(link, [])).toBe('P0001 nothing_to_answer');
  });
});

describe('silence is never an admission', () => {
  it('refuses an answer that leaves a line out, and no line is admitted by being left out', async () => {
    const s = await makeCase();
    const link = await issue(s);
    for (const left of [[0], [1], [2], [0, 1], [1, 2], [0, 2], [0, 1, 2]]) {
      const lines = usual(s).filter((_, i) => !left.includes(i));
      expect(await refused(link, lines), left.join()).toBe('P0001 lines_mismatch');
    }
    expect((await ledgerOf(s.caseId)).map((l) => [l.status, l.admitted_cents])).toEqual([['claimed', null], ['claimed', null], ['claimed', null]]);
    expect(await counts(s.caseId)).toMatchObject({ responses: 0, lines: 0 });
    expect(await statusOf(s.caseId)).toBe('awaiting_advocate');
    // the link still works for a whole answer
    expect((await submit(link, usual(s))).late).toBe(false);
  });

  it('refuses a repeated line, a line of another case, an unknown line, and an empty answer', async () => {
    const s = await makeCase();
    const other = await makeCase();
    const link = await issue(s);
    const [a, b, c] = usual(s) as [LineAnswer, LineAnswer, LineAnswer];
    for (const [name, lines] of [
      ['repeated', [a, b, c, a]],
      ['another case', [a, b, { ...c, ledger_line_id: other.lines[2]!.id }]],
      ['extra line of another case', [a, b, c, admit(other.lines[0]!.id)]],
      ['unknown', [a, b, { ...c, ledger_line_id: randomUUID() }]],
      ['empty', []],
    ] as const) {
      expect(await refused(link, lines), name).toBe('P0001 lines_mismatch');
    }
    expect((await ledgerOf(other.caseId)).every((l) => l.status === 'claimed')).toBe(true);
  });

  it('property: whatever lines are left out, nothing is admitted and nothing is written', async () => {
    const s = await makeCase({ amounts: [10, 20, 30, 40, 50, 60] });
    const link = await issue(s);
    await fc.assert(fc.asyncProperty(
      fc.subarray([0, 1, 2, 3, 4, 5], { minLength: 0, maxLength: 5 }),
      async (kept) => {
        const lines = kept.map((i) => admit(s.lines[i]!.id));
        expect(await refused(link, lines)).toBe('P0001 lines_mismatch');
      }), { numRuns: 20 });
    expect((await ledgerOf(s.caseId)).every((l) => l.status === 'claimed' && l.admitted_cents === null)).toBe(true);
    expect(await counts(s.caseId)).toMatchObject({ responses: 0, lines: 0, docs: 0 });
  });
});

describe('answers that do not fit their line', () => {
  const BASE = (s: Scenario): LineAnswer[] => usual(s);
  const cases: [string, (s: Scenario, lines: LineAnswer[]) => unknown][] = [
    ['an answer that is not a list', () => ({ not: 'a list' })],
    ['a line that is not an object', (_s, l) => [...l.slice(0, 2), 'x']],
    ['an id that is not a uuid', (_s, l) => [l[0], l[1], { ...l[2]!, ledger_line_id: 'not-a-uuid' }]],
    ['an unknown position', (_s, l) => [l[0], l[1], { ...l[2]!, position: 'maybe' }]],
    ['no position', (_s, l) => [l[0], l[1], { ledger_line_id: l[2]!.ledger_line_id }]],
    ['admit with another amount', (_s, l) => [{ ...l[0]!, admitted_cents: 5 }, l[1], l[2]]],
    ['admit with a reason', (_s, l) => [{ ...l[0]!, reason_code: 'other' }, l[1], l[2]]],
    ['admit with a written reason', (_s, l) => [{ ...l[0]!, reason: 'because' }, l[1], l[2]]],
    ['admit part of nothing', (_s, l) => [l[0], { ...l[1]!, admitted_cents: 0 }, l[2]]],
    ['admit part, the whole amount', (s, l) => [l[0], { ...l[1]!, admitted_cents: s.lines[1]!.amount }, l[2]]],
    ['admit part, more than the amount', (s, l) => [l[0], { ...l[1]!, admitted_cents: s.lines[1]!.amount + 1 }, l[2]]],
    ['admit part with no amount', (_s, l) => [l[0], { ledger_line_id: l[1]!.ledger_line_id, position: 'admit_part' }, l[2]]],
    ['admit part, a fraction of a cent', (_s, l) => [l[0], { ...l[1]!, admitted_cents: 12.5 }, l[2]]],
    ['admit part, a negative amount', (_s, l) => [l[0], { ...l[1]!, admitted_cents: -1 }, l[2]]],
    ['admit part, an amount in text', (_s, l) => [l[0], { ...l[1]!, admitted_cents: '5' }, l[2]]],
    ['admit part, an amount with 17 digits', (_s, l) => [l[0], { ...l[1]!, admitted_cents: 12345678901234567 }, l[2]]],
    ['dispute but admit an amount', (_s, l) => [l[0], l[1], { ...l[2]!, admitted_cents: 5 }]],
    ['a reason that is not on the list', (_s, l) => [l[0], l[1], { ...l[2]!, reason_code: 'bogus' }]],
    ['a written reason of 5001 characters', (_s, l) => [l[0], l[1], { ...l[2]!, reason: 'x'.repeat(5001) }]],
    ['evidence that is not a uuid', (_s, l) => [l[0], l[1], { ...l[2]!, evidence_doc_id: 'nope' }]],
  ];

  it.each(cases)('refuses %s', async (_name, mutate) => {
    const s = await makeCase();
    const link = await issue(s);
    expect(await refused(link, mutate(s, BASE(s)))).toBe('P0001 bad_answer');
  });

  it('refuses a missing submission id, a statement of 20001 characters, and a missing hash', async () => {
    const s = await makeCase();
    const link = await issue(s);
    expect(await errorOf(db.tryAs(SERVER, CALL, [link.hash, null, null, JSON.stringify(usual(s)), '{}']))).toBe('P0001 bad_answer');
    expect(await refused(link, usual(s), { statement: 'x'.repeat(20_001) })).toBe('P0001 bad_answer');
    expect(await errorOf(db.tryAs(SERVER, CALL, [null, randomUUID(), null, JSON.stringify(usual(s)), '{}']))).toBe('P0001 bad_answer');
  });

  it('writes nothing when the last line is wrong: the first lines, the answer and the link are all untouched', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const lines = usual(s);
    lines[2] = { ...lines[2]!, admitted_cents: 5 };
    expect(await errorOf(db.as(SERVER, CALL, argsOf(link.hash, lines)))).toBe('P0001 bad_answer');
    expect(await counts(s.caseId)).toMatchObject({ responses: 0, lines: 0, docs: 0 });
    expect((await ledgerOf(s.caseId)).every((l) => l.status === 'claimed')).toBe(true);
    expect(await statusOf(s.caseId)).toBe('awaiting_advocate');
    expect(await deadlineStatus(s.caseId)).toBe('open');
    expect((await linkRow(link.id)).used_at).toBeNull();
    expect((await submit(link, usual(s))).late).toBe(false); // the link was not spent
  });
});

describe('the evidence of an answer', () => {
  it('accepts the advocate\'s own uploads to this case, on a line and on the answer', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const lines = usual(s);
    lines[2] = { ...lines[2]!, evidence_doc_id: s.docs[1] };
    const { response_id } = await submit(link, lines, { docs: [s.docs[0]!, s.docs[0]!] });
    expect(await db.query('select evidence_doc_id from public.response_lines where response_id = $1 and position = $2', [response_id, 'dispute'])).toEqual([{ evidence_doc_id: s.docs[1] }]);
    expect(await db.query('select document_id from public.response_documents where response_id = $1', [response_id])).toEqual([{ document_id: s.docs[0] }]);
  });

  it('refuses a document of another case, the complainant\'s own upload, and one that does not exist', async () => {
    const s = await makeCase();
    const other = await makeCase();
    const link = await issue(s);
    for (const [name, doc] of [['another case', other.docs[0]!], ['complainant', s.complainantDoc], ['missing', randomUUID()]] as const) {
      expect(await refused(link, usual(s), { docs: [doc] }), `${name} on the answer`).toBe('P0001 evidence_unknown');
      const lines = usual(s);
      lines[0] = { ...lines[0]!, evidence_doc_id: doc } as LineAnswer;
      lines[0] = { ledger_line_id: s.lines[0]!.id, position: 'admit', evidence_doc_id: doc };
      expect(await refused(link, lines), `${name} on a line`).toBe('P0001 evidence_unknown');
    }
  });
});

// ---------- the link is for one case, once, for a while ----------

describe('a link that cannot be used', () => {
  it('refuses an unknown link', async () => {
    const s = await makeCase();
    expect(await refused({ token: 'x', hash: hashOf('nobody'), id: '' }, usual(s))).toBe('P0001 link_unknown');
  });

  it('refuses an expired link, the second it expires', async () => {
    const s = await makeCase();
    const past = await issueRaw(s, { created_at: new Date(Date.now() - 4 * 86_400_000).toISOString(), expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(await refused(past, usual(s))).toBe('P0001 link_expired');
    const soon = await issueRaw(s, { created_at: new Date(Date.now() - 1000).toISOString(), expires_at: new Date(Date.now() + 60 * 60_000).toISOString() });
    expect((await submit(soon, usual(s))).late).toBe(false);
  });

  it('refuses a used link, whatever is sent, and a revoked link', async () => {
    const s = await makeCase();
    const link = await issue(s);
    await submit(link, usual(s));
    expect(await refused(link, usual(s))).toBe('P0001 link_used');
    expect(await refused(link, [])).toBe('P0001 link_used');
    const t = await makeCase();
    const revoked = await issueRaw(t, { revoked_at: new Date().toISOString() });
    expect(await refused(revoked, usual(t))).toBe('P0001 link_revoked');
  });

  it('refuses a link whose case has another advocate now, and writes nothing', async () => {
    const s = await makeCase();
    const link = await issue(s);
    await db.query('update public.cases set advocate_id = $2 where id = $1', [s.caseId, advocateB]);
    expect(await refused(link, usual(s))).toBe('P0001 link_revoked');
    expect(await counts(s.caseId)).toMatchObject({ responses: 0, lines: 0 });
  });

  it('keeps a link to its own case: the answers of another case\'s lines are refused', async () => {
    const mine = await makeCase();
    const theirs = await makeCase();
    const link = await issue(mine);
    expect(await refused(link, usual(theirs))).toBe('P0001 lines_mismatch');
    expect(await counts(theirs.caseId)).toMatchObject({ responses: 0, lines: 0 });
  });

  it('refuses a case that moved on without ever being overdue (no overdue event to show the answer is late)', async () => {
    const s = await makeCase();
    const link = await issue(s);
    expect(await errorOf(db.undo(async () => {
      await forceStatus(db, s.caseId, 'escalated');
      await become(db, SERVER);
      return db.query(CALL, argsOf(link.hash, usual(s)));
    }))).toBe('P0001 case_not_open');
  });

  it.each(['received', 'preliminary_enquiry', 'advocate_responded'])(
    'accepts nothing while the case is %s (it is not waiting for an answer)', async (status) => {
      const s = await makeCase();
      const link = await issue(s);
      const message = await errorOf(db.undo(async () => {
        await forceStatus(db, s.caseId, status);
        await become(db, SERVER);
        return db.query(CALL, argsOf(link.hash, usual(s)));
      }));
      expect(message).toBe('P0001 case_not_open');
    });

  it('runs the same refusal for a link used twice, and the second time it writes nothing', async () => {
    const s = await makeCase();
    const link = await issue(s);
    await submit(link, usual(s));
    const before = await counts(s.caseId);
    expect(await errorOf(db.as(SERVER, CALL, argsOf(link.hash, usual(s))))).toBe('P0001 link_used');
    expect(await counts(s.caseId)).toEqual(before);
  });
});

describe('sending the same submit again', () => {
  it('returns the same answer and writes nothing; a different submit is refused as used', async () => {
    const s = await makeCase();
    const link = await issue(s);
    const submissionId = randomUUID();
    const first = await submit(link, usual(s), { submissionId, statement: 'once' });
    const before = await counts(s.caseId);
    const again = await submit(link, usual(s), { submissionId, statement: 'twice' });
    expect(again).toEqual({ ...first, replayed: true });
    expect(await counts(s.caseId)).toEqual(before);
    expect(await db.query('select statement from public.advocate_responses where id = $1', [first.response_id])).toEqual([{ statement: 'once' }]);
    expect(await refused(link, usual(s), { submissionId: randomUUID() })).toBe('P0001 link_used');
  });
});

// ---------- late ----------

// R03 v1.4, decided for each of the 18 statuses (see the table in 0011). A status either takes the answer,
// stores it late (only when the case has an overdue event), or refuses it with case_not_open.
describe('which statuses take an answer, store it late, or refuse it', () => {
  const OPEN = ['awaiting_advocate', 'overdue'];
  const STORED_LATE = ['escalated', 'ledger_review', 'investigation', 'ihadr', 'order_drafted', 'order_issued',
    'settlement_tracking', 'referred_tribunal', 'advised_to_court', 'closed_recovered', 'reopened', 'rejected_no_substance'];
  const REFUSED = ['received', 'preliminary_enquiry', 'redirected_out_of_scope', 'advocate_responded'];
  const ALL = [...OPEN, ...STORED_LATE, ...REFUSED];

  it('decides every one of the 18 statuses exactly once', () => {
    expect([...ALL].sort()).toEqual([...CASE_STATUSES].sort());
    expect(new Set(ALL).size).toBe(18);
  });

  const expected = (status: string, overdueEvent: boolean): 'accepted' | 'stored_late' | 'refused' =>
    OPEN.includes(status) ? 'accepted' : STORED_LATE.includes(status) && overdueEvent ? 'stored_late' : 'refused';

  for (const status of CASE_STATUSES) {
    for (const overdueEvent of [false, true]) {
      it(`${status}, with${overdueEvent ? '' : 'out'} an overdue event: ${expected(status, overdueEvent)}`, async () => {
        const s = await makeCase();
        const link = await issue(s);
        const outcome = await db.undo(async () => {
          await forceStatus(db, s.caseId, status);
          if (overdueEvent) {
            await db.query(`insert into public.case_events (case_id, from_status, to_status, actor_type) values ($1, null, 'overdue', 'system')`, [s.caseId]);
          }
          await become(db, SERVER);
          try {
            const [row] = await db.query<{ r: Result }>(CALL, argsOf(link.hash, usual(s)));
            return { accepted: true, late: row!.r.late };
          } catch (error) {
            return { accepted: false, message: (error as Error).message };
          }
        });
        const want = expected(status, overdueEvent);
        if (want === 'refused') expect(outcome).toMatchObject({ accepted: false, message: expect.stringContaining('case_not_open') });
        else expect(outcome).toMatchObject({ accepted: true, late: want === 'stored_late' ? true : expect.any(Boolean) });
      });
    }
  }
});

describe('a late answer', () => {
  // The notice's last day, 14 December: the answer period expires at 00:00 in Nairobi on the 15th, 21:00 UTC on the 14th.
  const LAST_DAY = '2026-12-14';
  const DUE = Date.parse(deadlineExpiresAt(LAST_DAY));

  /** Submits at a fixed Commission clock, inside a transaction that is rolled back; returns what it left. */
  async function submitAt(clockMs: number, s: Scenario, link: Link) {
    return db.undo(async () => {
      await db.run(`create or replace function app.clock_now() returns timestamptz language sql stable as $$ select '${new Date(clockMs).toISOString()}'::timestamptz $$`);
      await become(db, SERVER);
      const [row] = await db.query<{ r: Result }>(CALL, argsOf(link.hash, usual(s)));
      await db.run('reset role');
      const [response] = await db.query<{ late: boolean; submitted_at: string }>('select late, submitted_at::text from public.advocate_responses where id = $1', [row!.r.response_id]);
      return { result: row!.r, late: response!.late, deadline: await deadlineStatus(s.caseId), status: await statusOf(s.caseId) };
    });
  }

  it('is accepted at the very instant the period expires, and marked late; one second earlier it is on time', async () => {
    const s = await makeCase({ lastDay: LAST_DAY });
    const link = await issue(s);
    expect(await submitAt(DUE - 1000, s, link)).toMatchObject({ late: false, deadline: 'met', status: 'advocate_responded' });
    expect(await submitAt(DUE, s, link)).toMatchObject({ late: true, deadline: 'overdue', status: 'advocate_responded' });
    expect(await submitAt(DUE + 1000, s, link)).toMatchObject({ late: true, deadline: 'overdue', status: 'advocate_responded' });
    expect(await submitAt(DUE - 1, s, link)).toMatchObject({ late: false });
  });

  it('property: late is exactly isOverdue() of the notice\'s last day, at any instant', async () => {
    const s = await makeCase({ lastDay: LAST_DAY });
    const link = await issue(s);
    await fc.assert(fc.asyncProperty(fc.integer({ min: -72 * 3_600_000, max: 72 * 3_600_000 }), async (offset) => {
      const at = DUE + offset;
      const got = await submitAt(at, s, link);
      expect(got.late).toBe(isOverdue(new Date(at).toISOString(), LAST_DAY));
      expect(got.deadline).toBe(got.late ? 'overdue' : 'met');
    }), { numRuns: 25 });
  });

  it('is accepted after the timer has made the case overdue; the deadline stays overdue and the case moves on', async () => {
    const s = await makeCase({ status: 'overdue', lastDay: LAST_DAY });
    const link = await issue(s);
    const result = await submit(link, usual(s));
    expect(result.late).toBe(true);
    expect(await statusOf(s.caseId)).toBe('advocate_responded');
    expect(await deadlineStatus(s.caseId)).toBe('overdue');
    expect((await db.query<{ from_status: string; actor_type: string }>(
      `select from_status::text as from_status, actor_type::text as actor_type from public.case_events where case_id = $1 and to_status = 'advocate_responded'`, [s.caseId])))
      .toEqual([{ from_status: 'overdue', actor_type: 'system' }]);
  });

  it('after the case moved past overdue: stored, marked late and shown to the officer; no status, ledger or deadline change', async () => {
    const s = await makeCase({ status: 'overdue', lastDay: LAST_DAY_PAST });
    await db.query(`select app.apply_transition($1, 'escalated', 'officer', $2, null, null, null, now())`, [s.caseId, ids.officer]);
    const before = await ledgerOf(s.caseId);
    const link = await issue(s);
    const result = await submit(link, usual(s), { statement: 'late reply', docs: [s.docs[0]!] });

    expect(result).toMatchObject({ late: true, replayed: false });
    expect(await db.query('select late, statement from public.advocate_responses where id = $1', [result.response_id]))
      .toEqual([{ late: true, statement: 'late reply' }]);
    expect(await db.query('select count(*)::int as n from public.response_lines where response_id = $1', [result.response_id])).toEqual([{ n: 3 }]);
    expect(await ledgerOf(s.caseId)).toEqual(before);
    expect(await statusOf(s.caseId)).toBe('escalated');
    expect(await deadlineStatus(s.caseId)).toBe('overdue');
    expect((await db.query(`select 1 from public.case_events where case_id = $1 and to_status = 'advocate_responded'`, [s.caseId]))).toEqual([]);
    expect((await linkRow(link.id)).response_id).toBe(result.response_id);
    // the link is spent, so the same answer cannot be sent again
    expect(await refused(link, usual(s))).toBe('P0001 link_used');
  });

  it('is late whenever the case is overdue, even with no deadline row', async () => {
    const s = await makeCase({ status: 'overdue', lastDay: null });
    expect((await submit(await issue(s), usual(s))).late).toBe(true);
  });

  it('is on time when there is no deadline row to be late against', async () => {
    const s = await makeCase({ lastDay: null });
    const result = await submit(await issue(s), usual(s));
    expect(result.late).toBe(false);
    expect(await deadlineStatus(s.caseId)).toBeUndefined();
  });

  it('never lets the timer touch an answered case: nothing is marked overdue afterwards', async () => {
    for (const lastDay of [LAST_DAY_FAR, LAST_DAY_PAST]) {
      const s = await makeCase({ lastDay });
      const link = await issue(s);
      const state = await db.undo(async () => {
        await become(db, SERVER);
        await db.query('select public.finish_holiday_recompute($1::jsonb)', ['[]']);
        await db.query(CALL, argsOf(link.hash, usual(s)));
        const [run] = await db.query<{ r: Record<string, number> }>(`select public.run_timers('{0.5,0.9}'::numeric[], $1::timestamptz) as r`, ['2099-12-31T21:00:00Z']);
        await db.run('reset role');
        return {
          run: run!.r,
          status: await statusOf(s.caseId),
          deadline: await deadlineStatus(s.caseId),
          overdueEvents: (await db.query('select 1 from public.timer_events where case_id = $1 and kind = \'overdue\'', [s.caseId])).length,
        };
      });
      expect(state.status, lastDay).toBe('advocate_responded');
      expect(state.overdueEvents, lastDay).toBe(0);
      expect(state.deadline, lastDay).toBe(lastDay === LAST_DAY_FAR ? 'met' : 'overdue');
    }
  });
});

describe('the demo clock', () => {
  it('counts a late answer on the demo clock, and does not expire a link that real time has not expired', async () => {
    const tenDays = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const s = await makeCase({ lastDay: tenDays });
    const link = await issue(s);
    const got = await db.undo(async () => {
      await db.query('update public.timer_state set demo_clock_enabled = true, demo_offset_days = 30');
      await become(db, SERVER);
      const [row] = await db.query<{ r: Result }>(CALL, argsOf(link.hash, usual(s)));
      await db.run('reset role');
      const [response] = await db.query<{ same: boolean }>(
        `select submitted_at = now() + interval '30 days' as same from public.advocate_responses where id = $1`, [row!.r.response_id]);
      return { late: row!.r.late, same: response!.same };
    });
    expect(got).toEqual({ late: true, same: true });
    // with the clock off, the same answer is on time
    expect((await submit(link, usual(s))).late).toBe(false);
  });
});

// ---------- the answer is what the ledger code says it is ----------

describe('property: the SQL answer is the ledger code\'s answer', () => {
  const answerArb = (amount: number) => fc.oneof(
    fc.constant<Answer>({ position: 'admit' }),
    fc.record({ cents: fc.integer({ min: 1, max: amount - 1 }), reason: fc.constantFrom('fees_claimed', 'already_paid_to_client', 'paid_to_third_party', 'never_received', 'other', undefined) })
      .map(({ cents, reason }): Answer => ({ position: 'admit_part', admittedCents: cents, ...(reason ? { reason } : {}) })),
    fc.constantFrom('fees_claimed', 'already_paid_to_client', 'paid_to_third_party', 'never_received', 'other', undefined)
      .map((reason): Answer => ({ position: 'dispute', ...(reason ? { reason } : {}) })),
  );

  it('writes exactly the ledger columns applyAnswer builds, and the admitted total is the sum of the admitted parts', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.integer({ min: 2, max: 1_000_000_000_000 }), { minLength: 1, maxLength: 6 }).chain((amounts) =>
        fc.tuple(fc.constant(amounts), fc.tuple(...amounts.map(answerArb)))),
      async ([amounts, answers]) => {
        await db.undo(async () => {
          const s = await makeCase({ amounts });
          const link = await issueRaw(s, {});
          const wire: LineAnswer[] = answers.map((a, i) => ({
            ledger_line_id: s.lines[i]!.id, position: a.position,
            ...(a.position === 'admit_part' ? { admitted_cents: a.admittedCents } : {}),
            ...(a.reason ? { reason_code: a.reason } : {}),
          }));
          await become(db, SERVER);
          await db.query(CALL, argsOf(link.hash, wire));
          await db.run('reset role');

          const rows = await ledgerOf(s.caseId);
          let admitted = 0;
          for (let i = 0; i < answers.length; i++) {
            const a = answers[i]!;
            const expected = applyAnswer({ amount_cents: amounts[i]! }, a);
            const row = rows.find((r) => r.id === s.lines[i]!.id)!;
            expect({ status: row.status, admitted_cents: row.admitted_cents, not_admitted_reason: row.not_admitted_reason }, `line ${i}`).toEqual(expected);
            admitted += a.position === 'admit' ? amounts[i]! : a.position === 'admit_part' ? a.admittedCents! : 0;
          }
          expect(ledgerSummary([], rows).claim.admittedCents).toBe(admitted);
          expect(await statusOf(s.caseId)).toBe('advocate_responded');
        });
      }), { numRuns: 30 });
  });
});

// ---------- two things at the same moment: a real server only ----------

describe.runIf(SERVER_URL)('an answer and the timer at the same moment (real server only)', () => {
  // 30 days from the run, so the test does not expire.
  const LAST_DAY = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const AFTER_DUE = `${LAST_DAY}T21:00:01Z`;
  const timerSql = `select public.run_timers('{0.5}'::numeric[], $1::timestamptz) as r`;
  let main: TestDb;
  let timer: TestDb;
  let answer: TestDb;

  beforeAll(async () => {
    main = await startDb();
    for (const [name, role] of [['officer', 'officer']] as const) {
      await main.query('insert into auth.users (id, email) values ($1, $2)', [ids[name], `${name}@docket.example`]);
      await main.query('insert into public.users (id, role, full_name) values ($1, $2, $3)', [ids[name], role, `Demo ${name}`]);
    }
    await main.query('select public.finish_holiday_recompute($1::jsonb)', ['[]']);
    timer = await main.connect();
    answer = await main.connect();
    for (const connection of [main, timer, answer]) await connection.run(`set lock_timeout = '15s'`);
  });
  afterAll(async () => { await timer.close(); await answer.close(); await main.close(); });

  /** A case waiting for an answer, built on the main connection (committed), against the right database. */
  async function build(): Promise<{ s: Scenario; link: Link }> {
    const previous = db;
    db = main; // the helpers above use `db`
    try {
      complainant = (await main.query<{ id: string }>(`insert into public.complainants (name) values ('Demo Complainant') returning id`))[0]!.id;
      advocateA = (await main.query<{ id: string }>(
        `insert into public.advocates (full_name, admission_no) values ('Wakili Sampuli', $1) returning id`, [`DEMO/RACE/${randomUUID().slice(0, 8).toUpperCase()}`]))[0]!.id;
      const s = await makeCase({ lastDay: LAST_DAY, advocate: advocateA });
      const token = tokenOf();
      await main.query(`insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour')`,
        [s.caseId, s.advocateId, hashOf(token)]);
      return { s, link: { token, hash: hashOf(token), id: '' } };
    } finally {
      db = previous;
    }
  }

  async function waitUntilBlocked() {
    for (let i = 0; i < 200; i++) {
      const [row] = await main.query<{ n: number }>(`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
      if (row!.n > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('the second statement never waited for a lock');
  }
  const settled = (work: Promise<unknown>) => work.then((value) => ({ value }), (error: unknown) => ({ error: error as Error }));

  it('the timer first: the answer waits for it, then sees the case overdue and is marked late', async () => {
    const { s, link } = await build();
    await timer.run('begin');
    await become(timer, SERVER);
    const [ran] = await timer.query<{ r: Record<string, number> }>(timerSql, [AFTER_DUE]);
    expect(ran!.r.overdue).toBeGreaterThanOrEqual(1);

    await answer.run('begin');
    await become(answer, SERVER);
    const pending = settled(answer.query<{ r: Result }>(CALL, argsOf(link.hash, usual(s))));
    await waitUntilBlocked();
    await timer.run('commit');
    const outcome = await pending;
    expect('error' in outcome ? outcome.error.message : '').toBe('');
    await answer.run('commit');

    expect((outcome as { value: { r: Result }[] }).value[0]!.r.late).toBe(true);
    const [state] = await main.query<{ status: string; deadline: string }>(
      `select c.status::text as status, d.status::text as deadline from public.cases c join public.deadlines d on d.case_id = c.id and d.kind = 'advocate_response' where c.id = $1`, [s.caseId]);
    expect(state).toEqual({ status: 'advocate_responded', deadline: 'overdue' });
    expect((await main.query('select 1 from public.timer_events where case_id = $1 and kind = \'overdue\'', [s.caseId]))).toHaveLength(1);
  });

  it('the answer first: the timer skips the case for this run and does not wait', async () => {
    const { s, link } = await build();
    await answer.run('begin');
    await become(answer, SERVER);
    const [got] = await answer.query<{ r: Result }>(CALL, argsOf(link.hash, usual(s)));
    expect(got!.r.late).toBe(false); // the Commission's clock has not reached the expiry

    await timer.run('begin');
    await become(timer, SERVER);
    const started = Date.now();
    await timer.query(timerSql, [AFTER_DUE]); // skip locked: it must not wait for the answer's locks
    expect(Date.now() - started).toBeLessThan(10_000);
    await timer.run('commit');
    await answer.run('commit');

    const [state] = await main.query<{ status: string; deadline: string }>(
      `select c.status::text as status, d.status::text as deadline from public.cases c join public.deadlines d on d.case_id = c.id and d.kind = 'advocate_response' where c.id = $1`, [s.caseId]);
    expect(state).toEqual({ status: 'advocate_responded', deadline: 'met' });
    expect(await main.query('select 1 from public.timer_events where case_id = $1 and kind = \'overdue\'', [s.caseId])).toEqual([]);
    // a later run does nothing to it either
    await timer.run('begin');
    await become(timer, SERVER);
    const [later] = await timer.query<{ r: Record<string, number> }>(timerSql, [AFTER_DUE]);
    await timer.run('commit');
    expect(later!.r.overdue).toBe(0);
  });

  it('two answers on one link at once: one wins, the other is refused as used, and nothing is written twice', async () => {
    const { s, link } = await build();
    await answer.run('begin');
    await become(answer, SERVER);
    await answer.query(CALL, argsOf(link.hash, usual(s)));
    await timer.run('begin');
    await become(timer, SERVER);
    const second = settled(timer.query(CALL, argsOf(link.hash, usual(s))));
    await waitUntilBlocked();
    await answer.run('commit');
    const outcome = await second;
    await timer.run('rollback');
    expect('error' in outcome ? outcome.error.message : 'no error').toBe('link_used');
    expect(await main.query('select count(*)::int as n from public.advocate_responses where case_id = $1', [s.caseId])).toEqual([{ n: 1 }]);
  });
});
