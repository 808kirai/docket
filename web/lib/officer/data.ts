// The officer's reads and writes, as the signed-in officer (their own token, so row-level security applies
// to every call). Each function takes the Rest client it is given. A bad id is refused before any call.
// Lists carry no name, phone or number: the complainant and advocate are not selected here.
import { LinkError } from '../advocate-link/errors';
import type { Rest } from '../advocate-link/rest';
import { CASE_STATUSES, TERMINAL_STATUSES } from '../rules/constants';
import type { CaseStatus } from '../rules/types';
import type { RouteMove } from './route';
import type { QueueRow } from './queue';
import { queueOrder } from './queue';
import type { ReviewRow } from './review';
import type { LineRow } from '../ledger/types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuid(id: string): string {
  if (!UUID.test(id)) throw new RangeError('not an id');
  return id;
}

/** Every status that is not terminal: the queue shows open cases only. */
const OPEN_STATUSES = `(${CASE_STATUSES.filter((s) => !(TERMINAL_STATUSES as readonly string[]).includes(s)).join(',')})`;

/** The queue: open cases, overdue first. */
export async function listQueue(rest: Rest): Promise<QueueRow[]> {
  // The two reads do not depend on each other, so they go out together (one round trip of waiting, not two).
  const [cases, deadlines] = await Promise.all([
    rest.select('cases', `select=id,file_ref,status&status=in.${OPEN_STATUSES}&order=file_ref.asc&limit=200`),
    rest.select('deadlines', `select=case_id,due_at,status&status=in.(open,overdue)&kind=eq.advocate_response&limit=1000`),
  ]);
  const rows: QueueRow[] = cases.map((c) => {
    const mine = deadlines.filter((d) => d.case_id === c.id);
    const dueAt = mine.map((d) => String(d.due_at)).sort()[0] ?? null;
    const overdue = mine.some((d) => d.status === 'overdue');
    return { caseId: String(c.id), reference: String(c.file_ref), status: String(c.status), dueAt, overdue };
  });
  return queueOrder(rows);
}

export interface CaseView {
  id: string;
  reference: string;
  status: CaseStatus;
  civilSuitFiled: boolean | null;
  suggestions: { id: string; kind: string; output: unknown; createdAt: string }[];
  deadlines: { kind: string; startsOn: string | null; servedAt: string | null; dueAt: string; status: string }[];
  drafts: { id: string; kind: string; status: string; version: number; approvedBy1: string | null; approvedBy2: string | null; amountCents: number | null; body: string }[];
  audit: { created_at: string; action: string; entity: string; actor_db_role: string | null; case_id: string | null }[];
  /** Who the complaint is against and the screening flags stored with it (0016). A suggestion only. */
  screening?: { respondentType: string; flags: string[]; costsSuitStartedOn?: string | null };
  /**
   * Sections whose read failed. Their lists are empty here, so the page must say the section could not load:
   * an empty list that is really a failed read could hide an overdue answer. Names only, never data.
   */
  unreadable: CaseSection[];
}

export type CaseSection = 'suggestions' | 'deadlines' | 'drafts' | 'audit';

/**
 * A section of the case page that can be left empty. If its read fails, the section is empty, is listed in
 * `unreadable`, and the server log names the table and the error code (never the case id or any row).
 * The case itself is not optional.
 */
async function sectionRows(
  section: CaseSection,
  table: string,
  read: () => Promise<Record<string, unknown>[]>,
  unreadable: CaseSection[],
): Promise<Record<string, unknown>[]> {
  try {
    return await read();
  } catch (error) {
    const code = error instanceof LinkError ? error.code : error instanceof Error ? error.name : 'unknown';
    console.error(`case page: ${table} could not be read (${code}); the section is shown as unavailable`);
    unreadable.push(section);
    return [];
  }
}

/**
 * R23: the day the advocate's proceedings for unpaid costs started, as the complainant gave it on the form. Read only
 * for a case flagged R23_COSTS_SUIT. Null when it is not there or cannot be read: the flag is still shown.
 */
async function costsSuitStart(rest: Rest, caseId: string): Promise<string | null> {
  try {
    const [row] = await rest.select('help_forms', `select=form&case_id=eq.${caseId}&limit=1`);
    const date = (row?.form as Record<string, unknown> | undefined)?.s11i_proceedings_start_date;
    return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  } catch {
    return null;
  }
}

/** One case for the case view. Only the columns the officer's screens use. Null only when the case does not exist. */
export async function loadCase(rest: Rest, caseId: string): Promise<CaseView | null> {
  const id = uuid(caseId);
  // The case row decides whether there is a case at all, and the four sections only need the id. They are read together
  // with the case row, so the page waits for one round of reads, not five. A section that cannot be read is still marked
  // unreadable (sectionRows) and the marks are kept in the fixed order below, whatever order the reads finish in. A
  // missing case still returns null; its section reads are then discarded.
  const unreadable: CaseSection[] = [];
  const marks: CaseSection[][] = [[], [], [], []];
  // The case row is asked for first, so it is the first read on the wire.
  const caseRead = rest.select('cases', `select=id,file_ref,status,civil_suit_filed,respondent_type,screening_flags&id=eq.${id}&limit=1`);
  const sections = Promise.all([
    sectionRows('suggestions', 'ai_suggestions', () => rest.select('ai_suggestions', `select=id,kind,output_json,created_at&case_id=eq.${id}&order=created_at.desc`), marks[0]!),
    sectionRows('deadlines', 'deadlines', () => rest.select('deadlines', `select=kind,starts_on,served_at,due_at,status&case_id=eq.${id}&order=due_at.asc`), marks[1]!),
    sectionRows('drafts', 'drafts', () => rest.select('drafts', `select=id,kind,status,version,approved_by_1,approved_by_2,amount_cents,body&case_id=eq.${id}&order=created_at.asc`), marks[2]!),
    sectionRows('audit', 'audit_log', () => rest.select('audit_log', `select=created_at,action,entity,actor_db_role,case_id&case_id=eq.${id}&order=created_at.asc&limit=200`), marks[3]!),
  ]);
  const [caseRows, [suggestions, deadlines, drafts, audit]] = await Promise.all([caseRead, sections]);
  const [caseRow] = caseRows;
  if (!caseRow) return null;
  unreadable.push(...marks.flat());
  // R23: for a flagged case only, the start date is read after the case and its sections, so the common path stays one round.
  const storedFlags = Array.isArray(caseRow.screening_flags) ? caseRow.screening_flags.map(String) : [];
  // Left undefined (not null) when the case is not flagged, so the screening keeps its shape for every other case.
  const costsSuitStartedOn = storedFlags.includes('R23_COSTS_SUIT') ? await costsSuitStart(rest, id) : undefined;
  return {
    id,
    unreadable,
    reference: String(caseRow.file_ref),
    status: caseRow.status as CaseStatus,
    // A civil suit on these funds bars a surrender order (R07). The case flag, not the officer's tick box.
    civilSuitFiled: caseRow.civil_suit_filed === null ? null : caseRow.civil_suit_filed === true,
    suggestions: suggestions.map((s) => ({ id: String(s.id), kind: String(s.kind), output: s.output_json, createdAt: String(s.created_at) })),
    deadlines: deadlines.map((d) => ({
      kind: String(d.kind),
      startsOn: d.starts_on === null ? null : String(d.starts_on),
      servedAt: d.served_at === null ? null : String(d.served_at),
      dueAt: String(d.due_at),
      status: String(d.status),
    })),
    drafts: drafts.map((d) => ({
      id: String(d.id), kind: String(d.kind), status: String(d.status), version: Number(d.version),
      approvedBy1: d.approved_by_1 === null ? null : String(d.approved_by_1),
      approvedBy2: d.approved_by_2 === null ? null : String(d.approved_by_2),
      amountCents: d.amount_cents === null || d.amount_cents === undefined ? null : Number(d.amount_cents),
      body: String(d.body ?? ''),
    })),
    audit: audit as CaseView['audit'],
    // Only a case with a known type (an older case may have none) gets a screening; no type is never shown as "null".
    screening: typeof caseRow.respondent_type === 'string'
      ? { respondentType: caseRow.respondent_type, flags: storedFlags, costsSuitStartedOn }
      : undefined,
  };
}

/** The only call that moves a case. The database works out the officer from the token. */
export async function transitionCase(rest: Rest, move: RouteMove): Promise<string> {
  // R03: a call for an answer that carries its working days moves the case and makes the answer deadline in one
  // transaction (call_for_answer, migration 0026). The database still moves the status through transition_case.
  if (move.route === '53_4_cd' && move.workingDays !== undefined) {
    const status = await rest.rpc('call_for_answer', {
      p_case_id: uuid(move.caseId), p_reason: move.reason, p_rules_version: move.rulesVersion, p_working_days: move.workingDays,
    });
    if (typeof status !== 'string') throw new Error('call_for_answer returned no status');
    return status;
  }
  const status = await rest.rpc('transition_case', {
    p_case_id: uuid(move.caseId), p_to: move.to, p_reason: move.reason,
    p_route: move.route, p_rules_version: move.rulesVersion,
  });
  if (typeof status !== 'string') throw new Error('transition_case returned no status');
  return status;
}

export async function saveReview(rest: Rest, row: ReviewRow): Promise<void> {
  await rest.insert('review_decisions', row as unknown as Record<string, unknown>);
}

/** Four eyes: the database names the officer (auth.uid()) and says whether this was the first or the second approval. */
export async function approveDraft(rest: Rest, draftId: string): Promise<'first' | 'second'> {
  const step = await rest.rpc('approve_draft', { p_draft_id: uuid(draftId) });
  if (step !== 'first' && step !== 'second') throw new Error('approve_draft returned no step');
  return step;
}

/** The case's claim lines, for the ledger totals a draft is made from. Same columns as ledger/types.ts LineRow. */
export async function loadLedger(rest: Rest, caseId: string): Promise<LineRow[]> {
  const id = uuid(caseId);
  const rows = await rest.select('ledger_lines', `select=id,case_id,transaction_id,description,amount_cents,status,admitted_cents,not_admitted_reason,source_ref&case_id=eq.${id}&order=description.asc`);
  return rows as unknown as LineRow[];
}

/** A draft is created by the officer; the database checks the kind, the amount and the rules version. */
export async function saveDraft(rest: Rest, row: { case_id: string; kind: string; body: string; version: number; rules_version: string; amount_cents: number | null }): Promise<void> {
  await rest.insert('drafts', { ...row, case_id: uuid(row.case_id) });
}

/** Issuing an approved order: the existing move order_drafted -> order_issued, with the database guard (0014). */
export async function issueOrder(rest: Rest, caseId: string): Promise<string> {
  const status = await rest.rpc('transition_case', { p_case_id: uuid(caseId), p_to: 'order_issued', p_reason: null, p_route: null, p_rules_version: null });
  if (typeof status !== 'string') throw new Error('transition_case returned no status');
  return status;
}
