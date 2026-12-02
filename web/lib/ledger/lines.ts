// Layer 2, the claim lines: making one, and applying the advocate's answer to one.
//
// Pure functions. They return the columns to write; they never write, and they do no arithmetic
// on money (amounts are checked and copied). Only the server role may write the answer columns
// (status, admitted_cents, not_admitted_reason), see migration 0006.
//
// An answer's columns always satisfy the database check ledger_lines_admitted_fits_status:
//   admit       -> status 'admitted',        admitted_cents = the whole amount
//   admit_part  -> status 'partly_admitted', admitted_cents more than 0 and less than the amount
//   dispute     -> status 'disputed',        admitted_cents 0
// A line can be answered again (for example disputed, then admitted after evidence): the answer
// does not depend on the line's current status.
import type { NotAdmittedReason } from '../rules/types';
import { assertSourceRef } from './source';
import type { AnswerPosition, LineRow, LineUpdate, NewClaimLine } from './types';
import { toCents } from './rows';

export const NOT_ADMITTED_REASONS: readonly NotAdmittedReason[] = [
  'fees_claimed', 'already_paid_to_client', 'paid_to_third_party', 'never_received', 'other',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The advocate's position on one line. */
export interface Answer {
  position: AnswerPosition;
  /** Only for admit_part: the part admitted. For admit it may be left out or equal the amount;
   *  for dispute it may be left out or 0. */
  admittedCents?: number;
  /** Why the rest is not admitted. Not for admit. */
  reason?: NotAdmittedReason;
}

/** The row to insert for a new claim line. A new line is 'claimed' (the column default). */
export function newClaimLine(input: {
  caseId: string;
  transactionId?: string | null;
  description: string;
  amountCents: number;
  sourceRef: string;
}): NewClaimLine {
  if (typeof input.caseId !== 'string' || !UUID.test(input.caseId)) throw new RangeError('Expected a lower-case uuid');
  const tx = input.transactionId ?? null;
  if (tx !== null && (typeof tx !== 'string' || !UUID.test(tx))) throw new RangeError('Expected a lower-case uuid');
  if (typeof input.description !== 'string' || input.description.trim() === '') {
    throw new RangeError('A claim line needs a description');
  }
  const amountCents = toCents(input.amountCents);
  return {
    case_id: input.caseId,
    transaction_id: tx,
    description: input.description,
    amount_cents: amountCents,
    source_ref: assertSourceRef(input.sourceRef),
  };
}

/** The columns that record the advocate's answer. Throws RangeError for an answer that does not fit the line. */
export function applyAnswer(line: Pick<LineRow, 'amount_cents'>, answer: Answer): LineUpdate {
  const amount = toCents(line.amount_cents);
  const { position, admittedCents, reason } = answer;
  if (reason !== undefined && !NOT_ADMITTED_REASONS.includes(reason)) throw new RangeError('Unknown reason');
  if (admittedCents !== undefined && (!Number.isSafeInteger(admittedCents) || admittedCents < 0)) {
    throw new RangeError('Invalid amount in cents');
  }
  switch (position) {
    case 'admit':
      if (admittedCents !== undefined && admittedCents !== amount) {
        throw new RangeError('Admitting a line admits its whole amount; to admit part, use admit_part');
      }
      if (reason !== undefined) throw new RangeError('A line that is admitted in full has no reason');
      return { status: 'admitted', admitted_cents: amount, not_admitted_reason: null };
    case 'admit_part':
      if (admittedCents === undefined || admittedCents <= 0 || admittedCents >= amount) {
        throw new RangeError('Admitting part of a line admits more than 0 and less than its amount');
      }
      return { status: 'partly_admitted', admitted_cents: admittedCents, not_admitted_reason: reason ?? null };
    case 'dispute':
      if (admittedCents !== undefined && admittedCents !== 0) {
        throw new RangeError('A disputed line admits nothing');
      }
      return { status: 'disputed', admitted_cents: 0, not_admitted_reason: reason ?? null };
    default:
      throw new RangeError('Unknown position');
  }
}

/**
 * The columns that mark a line unanswered. This only builds the update: WHEN a line becomes
 * unanswered is decided elsewhere. A line the advocate has answered is refused, so an answer is
 * never wiped by mistake.
 */
export function markUnanswered(line: Pick<LineRow, 'status'>): LineUpdate {
  if (line.status !== 'claimed' && line.status !== 'unanswered') {
    throw new RangeError('An answered line cannot be marked unanswered');
  }
  return { status: 'unanswered', admitted_cents: null, not_admitted_reason: null };
}
