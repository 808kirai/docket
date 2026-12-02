// An advocate's answer, checked here before it goes to the database, and turned into the lines the
// database function takes. The ledger rules are applyAnswer() in web/lib/ledger: this file calls it,
// so the web side and the database write the same numbers (db/tests/advocate-portal.test.ts checks it).
import { z } from 'zod';
import { applyAnswer, type Answer } from '../ledger/lines';
import { LinkError } from './errors';

export const MAX_STATEMENT = 20_000;
export const MAX_REASON = 5_000;
export const MAX_LINES = 500;
export const MAX_DOCUMENTS = 50;

const uuid = z.uuid();

const LineInput = z.object({
  ledgerLineId: uuid,
  position: z.enum(['admit', 'admit_part', 'dispute']),
  /** Only for admit_part: the part admitted, in cents (already parsed from the text the advocate typed). */
  admittedCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  reason: z.enum(['fees_claimed', 'already_paid_to_client', 'paid_to_third_party', 'never_received', 'other']).optional(),
  reasonText: z.string().max(MAX_REASON).optional(),
  evidenceDocId: uuid.optional(),
}).strict();

export const AnswerInput = z.object({
  statement: z.string().max(MAX_STATEMENT).optional(),
  lines: z.array(LineInput).min(1).max(MAX_LINES),
  documentIds: z.array(uuid).max(MAX_DOCUMENTS).default([]),
}).strict();

export type AnswerInputT = z.infer<typeof AnswerInput>;

/** One line as the database function reads it (see submit_advocate_response in migration 0011). */
export interface WireLine {
  ledger_line_id: string;
  position: 'admit' | 'admit_part' | 'dispute';
  admitted_cents?: number;
  reason_code?: string;
  reason?: string;
  evidence_doc_id?: string;
}

/**
 * Checks the answer against the open lines of the case and builds the lines for the database.
 * amountsByLine holds the amount in cents of every line that is still open. A line that is not in it,
 * or is given twice, is refused here; the database refuses a missing line too.
 * null means the link is already used: the case has no open lines to check against, so only the shape
 * is checked and the database decides (it answers a repeat of the same submission with the first answer).
 */
export function buildAnswer(input: unknown, amountsByLine: ReadonlyMap<string, number> | null): { statement: string | null; lines: WireLine[]; documentIds: string[] } {
  const parsed = AnswerInput.safeParse(input);
  if (!parsed.success) throw new LinkError('bad_input');
  const answer = parsed.data;

  const seen = new Set<string>();
  const lines: WireLine[] = [];
  for (const line of answer.lines) {
    if (seen.has(line.ledgerLineId) || (amountsByLine && !amountsByLine.has(line.ledgerLineId))) {
      throw new LinkError('lines_mismatch');
    }
    seen.add(line.ledgerLineId);

    let admittedCents = line.admittedCents;
    if (amountsByLine) {
      const ledgerAnswer: Answer = {
        position: line.position,
        ...(line.admittedCents !== undefined ? { admittedCents: line.admittedCents } : {}),
        ...(line.reason !== undefined ? { reason: line.reason } : {}),
      };
      try {
        admittedCents = applyAnswer({ amount_cents: amountsByLine.get(line.ledgerLineId)! }, ledgerAnswer).admitted_cents ?? undefined;
      } catch (error) {
        if (error instanceof RangeError) throw new LinkError('bad_answer');
        throw error;
      }
    }

    const wire: WireLine = { ledger_line_id: line.ledgerLineId, position: line.position };
    if (line.position === 'admit_part') wire.admitted_cents = admittedCents ?? 0;
    if (line.position !== 'admit' && line.reason) wire.reason_code = line.reason;
    if (line.position !== 'admit' && line.reasonText) wire.reason = line.reasonText;
    if (line.evidenceDocId) wire.evidence_doc_id = line.evidenceDocId;
    lines.push(wire);
  }
  if (amountsByLine && seen.size !== amountsByLine.size) throw new LinkError('lines_mismatch');

  const statement = answer.statement?.trim() ? answer.statement.trim() : null;
  return { statement, lines, documentIds: [...new Set(answer.documentIds)] };
}
