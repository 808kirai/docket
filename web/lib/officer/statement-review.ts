// What the statement review shows after a save: the message for a refusal code, and the four directions an officer
// can pick. Plain functions, so they can be tested without a page. The save is in app/(en)/staff/cases/[id]/review-actions.ts.
import type { MessageKey } from '../i18n';
import { FLOW_DIRECTIONS } from '../ledger/rows';

export type ReviewErrorCode =
  | 'bad_request' | 'forbidden' | 'none_picked' | 'direction_missing' | 'invalid_row' | 'already_saved' | 'db_failed';

export type ReviewStatus =
  | { kind: 'saved'; saved: number }
  | { kind: 'error'; code: ReviewErrorCode; row: number | null };

const CODES: readonly ReviewErrorCode[] = [
  'bad_request', 'forbidden', 'none_picked', 'direction_missing', 'invalid_row', 'already_saved', 'db_failed',
];
const COUNT = /^(0|[1-9][0-9]{0,6})$/;

/** The review status a page was sent back with, or null when the query has nothing of ours. */
export function reviewStatusOf(query: { review?: string; saved?: string; row?: string }): ReviewStatus | null {
  if (query.review === 'saved') return COUNT.test(query.saved ?? '') ? { kind: 'saved', saved: Number(query.saved) } : null;
  const code = CODES.find((c) => c === query.review);
  if (!code) return null;
  const row = COUNT.test(query.row ?? '') && Number(query.row) > 0 ? Number(query.row) : null;
  return { kind: 'error', code, row };
}

const ERROR_KEY: Record<ReviewErrorCode, MessageKey> = {
  bad_request: 'officer.review.error.bad_request',
  forbidden: 'officer.review.error.forbidden',
  none_picked: 'officer.review.error.none_picked',
  direction_missing: 'officer.review.error.direction_missing',
  invalid_row: 'officer.review.error.invalid_row',
  already_saved: 'officer.review.error.already_saved',
  db_failed: 'officer.review.error.db_failed',
};

export const reviewErrorKey = (code: ReviewErrorCode): MessageKey => ERROR_KEY[code];

/** The label key for each direction an officer may pick. There is no default. */
export const directionKey = (direction: (typeof FLOW_DIRECTIONS)[number]): MessageKey =>
  `officer.review.direction.${direction}` as MessageKey;

/**
 * The rows of one statement, in row order. Read a page at a time with selectAll: the order is stable, so no row
 * repeats or is skipped when the API caps a page.
 */
export const extractedRowsQuery = (caseId: string, documentId: string): string =>
  `select=id,row_no,occurred_on,paid_in_cents,withdrawn_cents&case_id=eq.${caseId}&document_id=eq.${documentId}&order=row_no.asc`;

/** Movements already saved under these source refs. One is enough to refuse the save, so the read is limited to one. */
export const savedRefsQuery = (caseId: string, refs: readonly string[]): string =>
  `select=source_ref&case_id=eq.${caseId}&source_ref=in.(${refs.map((ref) => `"${encodeURIComponent(ref)}"`).join(',')})&limit=1`;
