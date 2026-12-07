// From a parsed statement's rows and the officer's picks, to ledger rows: the web side of docsvc's
// to_ledger_rows (docsvc/parsers/ledger.py). Same checks, same order, same row numbers in the errors. The rule is
// tested against the Python rule's output on the same cases (testdata/python-ledger-cases.json).
//
// Nothing here adds money: the amount is the one non-zero column, copied. The officer picks the rows and the
// direction of each; there is no default, and an unpicked row is not turned into a ledger row.
import { FLOW_DIRECTIONS, toCents, type StatementLedgerRow } from './rows';
import type { FlowDirection } from '../rules/types';

/** The columns this rule reads from one extracted row (extracted_transactions). */
export interface ReviewRow {
  row_no: number;
  occurred_on: string;
  paid_in_cents: number | string | null;
  withdrawn_cents: number | string | null;
}

/** A refusal from the rule, with the row it is about (null when the row number is not a valid one). */
export class LedgerRowError extends Error {
  readonly code = 'invalid_ledger_row';
  constructor(readonly rowNo: number | null) {
    super('invalid_ledger_row');
    this.name = 'LedgerRowError';
  }
}

const isDirection = (value: string): value is FlowDirection =>
  (FLOW_DIRECTIONS as readonly string[]).includes(value);

/**
 * One ledger row for each row number in `directions`, in row order.
 * Refuses (LedgerRowError) an unknown row, a direction that is not one of the four, a row with both or neither of
 * paid in and withdrawn, and a statement that lists the same row number twice.
 */
export function statementLedgerRows(rows: readonly ReviewRow[], directions: ReadonlyMap<number, string>): StatementLedgerRow[] {
  const byNumber = new Map<number, ReviewRow>();
  for (const row of rows) {
    if (byNumber.has(row.row_no)) throw new LedgerRowError(row.row_no);
    byNumber.set(row.row_no, row);
  }

  const out: StatementLedgerRow[] = [];
  const picked = [...directions.keys()].sort((a, b) => a - b);
  for (const rowNo of picked) {
    const direction = directions.get(rowNo) ?? '';
    const row = byNumber.get(rowNo);
    if (!row || !isDirection(direction)) throw new LedgerRowError(rowNo > 0 ? rowNo : null);
    const paid = toCents(row.paid_in_cents ?? 0);
    const withdrawn = toCents(row.withdrawn_cents ?? 0);
    if ((paid > 0) === (withdrawn > 0)) throw new LedgerRowError(rowNo);
    out.push({
      occurred_on: row.occurred_on,
      amount_cents: paid > 0 ? paid : withdrawn,
      direction,
      row_no: rowNo,
    });
  }
  return out;
}
