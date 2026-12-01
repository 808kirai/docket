// Rows <-> rules shapes, and the movement builders (layer 1).
//
// Nothing here does arithmetic on money: amounts are checked (a positive or non-negative safe
// integer) and copied, never added. Totals come from lib/rules only (ledgerTotals, netHeldCents).
import type { FlowDirection, LedgerLine, MoneyMovement } from '../rules/types';
import { formatSourceRef, MANUAL_SOURCES } from './source';
import type { ManualSource } from './source';
import type { BigintColumn, LineRow, MovementRow, NewMovement } from './types';

export const FLOW_DIRECTIONS: readonly FlowDirection[] = [
  'client_to_advocate', 'third_party_to_advocate', 'advocate_to_client', 'advocate_to_third_party',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What docsvc hands back for one statement row (docsvc/parsers/ledger.py, LedgerRow). */
export interface StatementLedgerRow {
  occurred_on: string;
  amount_cents: number;
  direction: FlowDirection;
  row_no: number;
}

/** Who and what a statement row is entered for. */
export interface MovementContext {
  caseId: string;
  documentId: string;
  enteredBy: string;
  /** The extracted transaction this row came from, if the caller has one. Null: none. */
  transactionId?: string | null;
}

/** A bigint column as a number. Throws RangeError for a negative, fractional, unsafe or non-numeric value. */
export function toCents(value: BigintColumn): number {
  const n = typeof value === 'string' ? (/^[0-9]+$/.test(value) ? Number(value) : NaN) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) {
    throw new RangeError('Invalid amount in cents');
  }
  return n;
}

/** The shape the rules module takes for one claim line. A null admitted_cents becomes "not set". */
export function toRuleLine(row: LineRow): LedgerLine {
  const line: LedgerLine = { id: row.id, amountCents: toCents(row.amount_cents), status: row.status };
  if (row.admitted_cents !== null && row.admitted_cents !== undefined) line.admittedCents = toCents(row.admitted_cents);
  if (row.not_admitted_reason) line.notAdmittedReason = row.not_admitted_reason;
  return line;
}

/** The shape the rules module takes for one movement. */
export function toRuleMovement(row: MovementRow): MoneyMovement {
  return {
    id: row.id,
    amountCents: toCents(row.amount_cents),
    direction: row.direction,
    occurredOn: row.occurred_on,
    sourceRef: row.source_ref,
  };
}

/** True for a real calendar date written 'YYYY-MM-DD'. */
export function isIsoDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(ms).toISOString().slice(0, 10) === text;
}

/** Throws RangeError if the rows are from more than one case, so one case's figures never mix with another's. */
export function assertOneCase(rows: ReadonlyArray<{ case_id: string }>): void {
  const first = rows[0];
  if (!first) return;
  for (const row of rows) {
    if (row.case_id !== first.case_id) throw new RangeError('Rows from more than one case');
  }
}

function checkMovement(direction: FlowDirection, amountCents: number, occurredOn: string): void {
  if (!FLOW_DIRECTIONS.includes(direction)) throw new RangeError('Unknown direction');
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new RangeError('A movement amount must be a positive whole number of cents');
  }
  if (!isIsoDate(occurredOn)) throw new RangeError('A movement date must be a real date written YYYY-MM-DD');
}

function checkUuid(value: string): void {
  if (typeof value !== 'string' || !UUID.test(value)) throw new RangeError('Expected a lower-case uuid');
}

/**
 * The row to insert into money_movements for one statement row from docsvc. The source reference
 * is 'doc:<document id>#row:<row_no>'. Throws RangeError if anything is invalid; nothing is repaired.
 */
export function movementFromLedgerRow(row: StatementLedgerRow, ctx: MovementContext): NewMovement {
  checkMovement(row.direction, row.amount_cents, row.occurred_on);
  checkUuid(ctx.caseId);
  checkUuid(ctx.enteredBy);
  if (ctx.transactionId !== undefined && ctx.transactionId !== null) checkUuid(ctx.transactionId);
  return {
    case_id: ctx.caseId,
    transaction_id: ctx.transactionId ?? null,
    direction: row.direction,
    amount_cents: row.amount_cents,
    occurred_on: row.occurred_on,
    source_ref: formatSourceRef({ kind: 'doc', documentId: ctx.documentId, rowNo: row.row_no }),
    entered_by: ctx.enteredBy,
  };
}

/** A movement an officer enters by hand. `by` is one of the fixed words, never a name. */
export function newManualMovement(input: {
  caseId: string;
  enteredBy: string;
  by: ManualSource;
  direction: FlowDirection;
  amountCents: number;
  occurredOn: string;
}): NewMovement {
  checkMovement(input.direction, input.amountCents, input.occurredOn);
  checkUuid(input.caseId);
  checkUuid(input.enteredBy);
  if (!(MANUAL_SOURCES as readonly string[]).includes(input.by)) throw new RangeError('Invalid source reference');
  return {
    case_id: input.caseId,
    transaction_id: null,
    direction: input.direction,
    amount_cents: input.amountCents,
    occurred_on: input.occurredOn,
    source_ref: formatSourceRef({ kind: 'manual', by: input.by }),
    entered_by: input.enteredBy,
  };
}
