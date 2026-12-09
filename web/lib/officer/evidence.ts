// What the complaint still needs, for the officer. The checklist rules (checklist.ts, items.ts) run on the
// complaint's answers and the types of its documents. Only the missing items come back: no answer, no
// name and no storage path leaves this file.
import { checklistFor, checklistStatus, type Answers, type UploadedDocument } from '../checklist/checklist';
import type { ChecklistItem } from '../checklist/items';
import type { Rest } from '../advocate-link/rest';
import { selectAll } from './upload-state';
import { parseCheck, type UploadFlag } from './upload';

export interface EvidenceView {
  /** The checklist items the complaint needs and that no upload yet satisfies, in checklist order. */
  missing: ChecklistItem[];
  /** How many items the complaint needs in all. */
  required: number;
}

const CASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function loadEvidence(rest: Rest, caseId: string): Promise<EvidenceView> {
  if (!CASE_ID.test(caseId)) throw new Error('not an id');
  const forms = await rest.select('help_forms', `select=form&case_id=eq.${caseId}&limit=1`);
  const answers = (forms[0]?.form ?? {}) as Answers;
  // Only the type column is read. The storage path and the file are never needed for the checklist.
  const rows = await rest.select('documents', `select=type&case_id=eq.${caseId}`);
  const documents: UploadedDocument[] = rows.map((row) => ({ type: typeof row.type === 'string' ? (row.type as UploadedDocument['type']) : null }));

  const required = checklistFor(answers);
  const missing = checklistStatus(required, documents)
    .filter((s) => s.status === 'missing')
    .map((s) => s.item);
  return { missing, required: required.length };
}

// --- the statement review (step B): the latest statement and its rows, as the parser read them ---
// What the review table shows: the latest statement uploaded for a case, and its rows as the parser read them.
// Reads only, as the officer (the read policies on documents and extracted_transactions apply).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface ReviewLine {
  id: string;
  row_no: number;
  occurred_on: string;
  details: string | null;
  paid_in_cents: number;
  withdrawn_cents: number;
}

export interface StatementReview {
  documentId: string;
  /** The parser's check, read from documents.statement_check (stored at upload, never computed again). Null: none stored. */
  check: UploadFlag | null;
  rows: ReviewLine[];
}

const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value));

/** The latest statement for the case with its rows, or null when none has been uploaded. */
export async function latestStatementReview(rest: Rest, caseId: string): Promise<StatementReview | null> {
  if (!UUID.test(caseId)) return null;
  const docs = await rest.select(
    'documents',
    `select=id,statement_check&case_id=eq.${caseId}&type=in.(mpesa_statement,bank_statement)&order=created_at.desc&limit=1`,
  );
  const documentId = docs[0]?.id;
  const check = parseCheck(docs[0]?.statement_check);
  if (typeof documentId !== 'string' || !UUID.test(documentId)) return null;
  // Every row, a page at a time (the API returns at most PAGE_ROWS per request). The order is stable, so no row repeats or is skipped.
  const rows = await selectAll(rest, 'extracted_transactions', `select=id,row_no,occurred_on,details,paid_in_cents,withdrawn_cents&case_id=eq.${caseId}&document_id=eq.${documentId}&order=row_no.asc`);
  return {
    documentId,
    check,
    rows: rows.map((row) => ({
      id: String(row.id),
      row_no: num(row.row_no),
      occurred_on: String(row.occurred_on),
      details: typeof row.details === 'string' ? row.details : null,
      paid_in_cents: num(row.paid_in_cents ?? 0),
      withdrawn_cents: num(row.withdrawn_cents ?? 0),
    })),
  };
}
