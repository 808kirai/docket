// What is on file for a case's statement, read from the database: the latest statement document, its parser check
// (documents.statement_check) and how many rows were saved for it. The upload page shows this, not the address.
import type { Rest } from '../advocate-link/rest';
import type { UploadFlag } from './upload';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CHECKS: readonly UploadFlag[] = ['ok', 'inconsistent', 'unchecked'];
/** The API returns at most this many rows per request by default, so every read below pages through them. */
export const PAGE_ROWS = 1000;

export interface StoredStatement {
  documentId: string;
  /** The parser's check, stored at upload. Null for a document saved before the check was recorded. */
  check: UploadFlag | null;
  /** How many rows of the statement are saved. Zero: the document is on file but its rows are not. */
  rows: number;
}

/** Every row a query matches, read a page at a time. The query must not carry its own limit or offset. */
export async function selectAll(rest: Rest, table: string, query: string): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += PAGE_ROWS) {
    const page = await rest.select(table, `${query}&limit=${PAGE_ROWS}&offset=${offset}`);
    all.push(...page);
    if (page.length < PAGE_ROWS) return all;
  }
}

export async function storedStatement(rest: Rest, caseId: string): Promise<StoredStatement | null> {
  if (!UUID.test(caseId)) return null;
  // The latest statement first, of the two statement types only: a receipt or a letter is never "a statement".
  const docs = await rest.select(
    'documents',
    `select=id,statement_check&case_id=eq.${caseId}&type=in.(mpesa_statement,bank_statement)&order=created_at.desc&limit=1`,
  );
  const doc = docs[0];
  if (!doc || typeof doc.id !== 'string' || !UUID.test(doc.id)) return null;
  const rows = await selectAll(rest, 'extracted_transactions', `select=id&case_id=eq.${caseId}&document_id=eq.${doc.id}&order=row_no.asc`);
  const check = CHECKS.find((c) => c === doc.statement_check) ?? null;
  return { documentId: doc.id, check, rows: rows.length };
}
