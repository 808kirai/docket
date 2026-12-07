// What the review table shows: the latest statement uploaded for a case, and its rows as the parser read them.
// Reads only, as the officer (the read policies on documents and extracted_transactions apply).
import type { Rest } from '../advocate-link/rest';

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
  rows: ReviewLine[];
}

const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value));

/** The latest statement for the case with its rows, or null when none has been uploaded. */
export async function latestStatementReview(rest: Rest, caseId: string): Promise<StatementReview | null> {
  if (!UUID.test(caseId)) return null;
  const docs = await rest.select(
    'documents',
    `select=id&case_id=eq.${caseId}&type=in.(mpesa_statement,bank_statement)&order=created_at.desc&limit=1`,
  );
  const documentId = docs[0]?.id;
  if (typeof documentId !== 'string' || !UUID.test(documentId)) return null;
  const rows = await rest.select(
    'extracted_transactions',
    `select=id,row_no,occurred_on,details,paid_in_cents,withdrawn_cents&case_id=eq.${caseId}&document_id=eq.${documentId}&order=row_no.asc`,
  );
  return {
    documentId,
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
