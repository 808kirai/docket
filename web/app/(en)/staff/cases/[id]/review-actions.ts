'use server';
// The officer's review of a statement (step B). The rows the officer ticks become money movements, each with the
// direction the officer picked. Nothing is picked for the officer: a row with no direction is refused, and an
// unticked row is not saved. A row already saved is refused, so nothing is counted twice. The movements are
// written in one request, as the officer, under the money_movements policy (entered_by = the officer).
import { redirect } from 'next/navigation';
import { FLOW_DIRECTIONS, movementFromLedgerRow } from '../../../../../lib/ledger/rows';
import { formatSourceRef } from '../../../../../lib/ledger/source';
import { LedgerRowError, statementLedgerRows, type ReviewRow } from '../../../../../lib/ledger/statement-ledger';
import { DuplicateRowError } from '../../../../../lib/advocate-link/rest';
import { base } from '../../../../../lib/officer/paths';
import { extractedRowsQuery, savedRefsQuery } from '../../../../../lib/officer/statement-review';
import { selectAll } from '../../../../../lib/officer/upload-state';
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { requireStaff } from '../../../../../lib/staff/require';
import type { Lang } from '../../../../../lib/i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

export type ReviewCode =
  | 'bad_request' | 'forbidden' | 'none_picked' | 'direction_missing' | 'invalid_row' | 'already_saved' | 'db_failed';

export async function saveReview(formData: FormData): Promise<void> {
  const lang: Lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const documentId = field(formData, 'documentId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?review=forbidden`);
  if (!UUID.test(caseId) || !UUID.test(documentId)) redirect(`${path}?review=bad_request`);

  const outcome = await saveTicked(formData, caseId, documentId, staff.userId);
  if (!outcome.ok) {
    const row = outcome.rowNo ? `&row=${outcome.rowNo}` : '';
    redirect(`${path}?review=${outcome.code}${row}`);
  }
  redirect(`${path}?review=saved&saved=${outcome.saved}`);
}

type Saved = { ok: true; saved: number } | { ok: false; code: ReviewCode; rowNo?: number };

async function saveTicked(formData: FormData, caseId: string, documentId: string, userId: string): Promise<Saved> {
  // The picks: each ticked row (pick_<row no>) with its direction (dir_<row no>). Nothing is defaulted.
  const picked = new Map<number, string>();
  for (const [name, value] of formData.entries()) {
    const match = /^pick_([1-9][0-9]{0,6})$/.exec(name);
    if (!match || typeof value !== 'string') continue;
    const rowNo = Number(match[1]);
    const direction = field(formData, `dir_${rowNo}`);
    if (!(FLOW_DIRECTIONS as readonly string[]).includes(direction)) return { ok: false, code: 'direction_missing', rowNo };
    picked.set(rowNo, direction);
  }
  if (picked.size === 0) return { ok: false, code: 'none_picked' };

  let rest;
  let extracted: Record<string, unknown>[];
  try {
    rest = await officerRest();
    // Every row, a page at a time, in row order (see extractedRowsQuery).
    extracted = await selectAll(rest, 'extracted_transactions', extractedRowsQuery(caseId, documentId));
  } catch {
    return { ok: false, code: 'db_failed' };
  }

  const reviewRows: ReviewRow[] = extracted.map((row) => ({
    row_no: Number(row.row_no),
    occurred_on: String(row.occurred_on),
    paid_in_cents: row.paid_in_cents as number | string | null,
    withdrawn_cents: row.withdrawn_cents as number | string | null,
  }));
  const idByRow = new Map(extracted.map((row) => [Number(row.row_no), String(row.id)]));

  let ledger;
  try {
    ledger = statementLedgerRows(reviewRows, picked);
  } catch (error) {
    if (error instanceof LedgerRowError) return { ok: false, code: 'invalid_row', rowNo: error.rowNo ?? undefined };
    return { ok: false, code: 'db_failed' };
  }

  // A row already saved for this document is refused: nothing is counted twice.
  const refs = ledger.map((row) => formatSourceRef({ kind: 'doc', documentId, rowNo: row.row_no }));
  try {
    const existing = await rest!.select('money_movements', savedRefsQuery(caseId, refs));
    if (existing.length > 0) return { ok: false, code: 'already_saved' };
  } catch {
    return { ok: false, code: 'db_failed' };
  }

  const movements = ledger.map((row) => movementFromLedgerRow(row, {
    caseId,
    documentId,
    enteredBy: userId,
    transactionId: idByRow.get(row.row_no) ?? null,
  }));

  try {
    if (!rest!.insertMany) throw new RangeError('the database client cannot insert a batch');
    // One request: PostgREST saves all the movements or none. The officer's own token, so the policy applies.
    await rest!.insertMany('money_movements', movements as unknown as Record<string, unknown>[]);
  } catch (error) {
    // The database's unique index on statement rows refused a row: it was saved by a double click or another
    // officer, after the check above ran. Nothing was written (the batch is all or nothing).
    if (error instanceof DuplicateRowError) return { ok: false, code: 'already_saved' };
    return { ok: false, code: 'db_failed' };
  }
  return { ok: true, saved: movements.length };
}
