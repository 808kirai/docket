// A small made-up world for the tests: every role, two complainants, two advocates, three cases, and
// at least one row in every table. Text starting with PII- must never reach the audit log.
import { createHash } from 'node:crypto';
import { deadlineExpiresAt } from '../../web/lib/rules/index';
import { RULES_VERSION } from '../../web/lib/rules/constants';
import { inTransaction } from '../lib/db';
import type { TestDb } from './harness';

const userId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const USERS = {
  complainantA: userId(1),
  complainantB: userId(2),
  officer: userId(3),
  senior: userId(4),
  commissioner: userId(5),
  admin: userId(6),
  advocateX: userId(7),
  advocateY: userId(8),
} as const;
/** Signed in, but with no row in public.users. */
export const STRANGER = userId(99);

const ROLE_OF: Record<keyof typeof USERS, string> = {
  complainantA: 'complainant', complainantB: 'complainant', officer: 'officer', senior: 'senior_officer',
  commissioner: 'commissioner', admin: 'admin', advocateX: 'advocate', advocateY: 'advocate',
};

export interface World {
  complainants: { a: string; b: string };
  advocates: { x: string; y: string };
  /** a1: A against X, answer called for. b1: B against Y, just received. b2: B against Y, answer called for. */
  cases: { a1: string; b1: string; b2: string };
  suggestionId: string;
  ledgerLineA1: string;
}

export async function buildWorld(db: TestDb): Promise<World> {
  return inTransaction(db, async () => {
    const insert = async (sql: string, params: unknown[]): Promise<string> =>
      (await db.query<{ id: string }>(`${sql} returning id`, params))[0]!.id;

    for (const [name, id] of Object.entries(USERS)) {
      await db.query('insert into auth.users (id, email) values ($1, $2)', [id, `${name}@docket.example`]);
      await db.query('insert into public.users (id, role, full_name, phone) values ($1, $2, $3, $4)',
        [id, ROLE_OF[name as keyof typeof USERS], `PII-user-${name}`, 'PII-phone']);
    }
    await db.query('insert into auth.users (id, email) values ($1, $2)', [STRANGER, 'stranger@docket.example']);

    const complainant = (user: string, name: string) => insert(
      `insert into public.complainants (user_id, name, phone, county, id_number_encrypted) values ($1, $2, 'PII-phone', 'PII-county', '\\x01')`,
      [user, name]);
    // An admission number is unique and written in capitals without spaces (migration 0007).
    const advocate = (user: string, name: string, admissionNo: string) => insert(
      `insert into public.advocates (user_id, full_name, admission_no, firm) values ($1, $2, $3, 'PII-firm')`,
      [user, name, admissionNo]);
    const complainants = { a: await complainant(USERS.complainantA, 'PII-A'), b: await complainant(USERS.complainantB, 'PII-B') };
    const advocates = {
      x: await advocate(USERS.advocateX, 'PII-X', 'PII-ADMISSION-X'),
      y: await advocate(USERS.advocateY, 'PII-Y', 'PII-ADMISSION-Y'),
    };

    let suggestionId = '';
    let ledgerLineA1 = '';
    const addCase = async (who: 'a' | 'b', against: 'x' | 'y', answerCalledFor: boolean): Promise<string> => {
      const complainantUser = who === 'a' ? USERS.complainantA : USERS.complainantB;
      const advocateUser = against === 'x' ? USERS.advocateX : USERS.advocateY;
      const [created] = await db.query<{ case_id: string }>(
        `select case_id from app.insert_case($1, 'sw', 'web', 'advocate', 'PII-respondent', now())`, [complainants[who]]);
      const caseId = created!.case_id;
      await db.query('update public.cases set advocate_id = $2 where id = $1', [caseId, advocates[against]]);

      const document = (uploader: string, role: string) => insert(
        `insert into public.documents (case_id, created_by, uploader_role, storage_path, sha256) values ($1, $2, $3, 'PII-path', $4)`,
        [caseId, uploader, role, createHash('sha256').update(caseId + role).digest('hex')]);
      const doc = await document(complainantUser, 'complainant');
      const transaction = await insert(
        `insert into public.extracted_transactions (case_id, document_id, row_no, occurred_on, details, paid_in_cents, counterparty)
         values ($1, $2, 1, '2026-11-02', 'PII-details', 4500000, 'PII-party')`,
        [caseId, doc]);
      await db.query(`insert into public.help_forms (case_id, form) values ($1, '{"name": "PII-form"}')`, [caseId]);
      await db.query(
        `insert into public.money_movements (case_id, transaction_id, direction, amount_cents, occurred_on, source_ref)
         values ($1, $2, 'client_to_advocate', 4500000, '2026-11-02', $3)`, [caseId, transaction, `doc:${doc}#row:1`]);
      const line = await insert(
        `insert into public.ledger_lines (case_id, description, amount_cents, source_ref) values ($1, 'PII-line', 4500000, $2)`,
        [caseId, `doc:${doc}#row:1`]);
      await db.query(
        `insert into public.deadlines (case_id, kind, starts_on, working_days, last_day, due_at)
         values ($1, 'advocate_response', '2026-11-30', 10, '2026-12-14', $2)`, [caseId, deadlineExpiresAt('2026-12-14')]);
      await db.query(`insert into public.deadlines (case_id, kind, due_at) values ($1, 'reminder', now())`, [caseId]);
      const suggestion = await insert(
        `insert into public.ai_suggestions (case_id, kind, model, prompt_hash, redacted_input, output_json)
         values ($1, 'route', 'test-model', 'hash', 'PII-input', '{"text": "PII-output"}')`, [caseId]);
      await db.query(
        `insert into public.review_decisions (suggestion_id, officer_id, action, final_value) values ($1, $2, 'accept', '{"v": "PII-value"}')`,
        [suggestion, USERS.officer]);
      await db.query(
        `insert into public.drafts (case_id, kind, body, rules_version, amount_cents) values ($1, 'surrender_order', 'PII-body', $2, 6000000)`,
        [caseId, RULES_VERSION]);
      await db.query(
        `insert into public.verification_records (case_id, advocate_id, query, adapter, result)
         values ($1, $2, '{"q": "PII-query"}', 'mock', '{"r": "PII-result"}')`, [caseId, advocates[against]]);
      const settlement = await insert(
        `insert into public.settlements (case_id, terms, total_cents, agreed_at) values ($1, 'PII-terms', 4500000, now())`, [caseId]);
      await db.query(
        `insert into public.instalments (settlement_id, due_at, amount_cents) values ($1, now(), 1500000)`, [settlement]);
      await db.query(
        `insert into public.notifications (case_id, recipient_id, channel, template) values ($1, $2, 'sms', 'received')`,
        [caseId, complainantUser]);

      if (answerCalledFor) {
        await db.query(`select app.apply_transition($1, 'preliminary_enquiry', 'officer', $2, null, null, null, now())`,
          [caseId, USERS.officer]);
        await db.query(`select app.apply_transition($1, 'awaiting_advocate', 'officer', $2, null, '53_4_cd', $3, now())`,
          [caseId, USERS.officer, RULES_VERSION]);
        const evidence = await document(advocateUser, 'advocate');
        const response = await insert(
          `insert into public.advocate_responses (case_id, advocate_id, statement) values ($1, $2, 'PII-statement')`,
          [caseId, advocates[against]]);
        await db.query(
          `insert into public.response_documents (case_id, response_id, document_id) values ($1, $2, $3)`,
          [caseId, response, evidence]);
        await db.query(
          `insert into public.advocate_links (case_id, advocate_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '72 hours')`,
          [caseId, advocates[against], createHash('sha256').update('link:' + caseId).digest('hex')]);
        await db.query(
          `insert into public.response_lines (case_id, response_id, ledger_line_id, position, reason) values ($1, $2, $3, 'dispute', 'PII-reason')`,
          [caseId, response, line]);
        await db.query(
          `insert into public.notifications (case_id, recipient_id, channel, template) values ($1, $2, 'sms', 'call_for_answer')`,
          [caseId, advocateUser]);
      }
      if (suggestionId === '') [suggestionId, ledgerLineA1] = [suggestion, line];
      return caseId;
    };

    const cases = {
      a1: await addCase('a', 'x', true),
      b1: await addCase('b', 'y', false),
      b2: await addCase('b', 'y', true),
    };
    // One timer event, on the case with no answer called for, so the timer tests never touch it.
    await db.query(
      `insert into public.timer_events (case_id, deadline_id, kind, key, fired_at)
       select case_id, id, 'reminder', '0.5', now() from public.deadlines where case_id = $1 and kind = 'advocate_response'`, [cases.b1]);
    await db.query(`insert into public.public_holidays (date, name, kind) values ('2026-12-25', 'Christmas Day', 'fixed')`);
    await db.query(
      `insert into public.report_exports (created_by, report, as_of, row_count) values ($1, 'backlog', '2026-12-10', 3)`,
      [USERS.officer]);
    return { complainants, advocates, cases, suggestionId, ledgerLineA1 };
  });
}

/** Puts a case into any status, skipping the rules. Only the owner can, and only inside a test's undo(). */
export async function forceStatus(db: TestDb, caseId: string, status: string): Promise<void> {
  await db.query(`select set_config('app.moving_case', $1, true)`, [caseId]);
  await db.query('update public.cases set status = $2::public.case_status where id = $1', [caseId, status]);
  await db.query(`select set_config('app.moving_case', '', true)`);
}
