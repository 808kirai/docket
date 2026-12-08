// What is on file for a case's statement, read from the database: the latest statement document, its parser check
// (documents.statement_check) and how many rows were saved for it. The upload page shows this, not the address.
import type { Rest } from '../advocate-link/rest';
import type { UploadFlag } from './upload';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CHECKS: readonly UploadFlag[] = ['ok', 'inconsistent', 'unchecked'];

export interface StoredStatement {
  documentId: string;
  /** The parser's check, stored at upload. Null for a document saved before the check was recorded. */
  check: UploadFlag | null;
  /** How many rows of the statement are saved. Zero: the document is on file but its rows are not. */
  rows: number;
}

export async function storedStatement(rest: Rest, caseId: string): Promise<StoredStatement | null> {
  if (!UUID.test(caseId)) return null;
  const docs = await rest.select(
    'documents',
    `select=id,statement_check&case_id=eq.${caseId}&type=in.(mpesa_statement,bank_statement)&order=created_at.desc&limit=1`,
  );
  const doc = docs[0];
  if (!doc || typeof doc.id !== 'string' || !UUID.test(doc.id)) return null;
  const rows = await rest.select('extracted_transactions', `select=id&case_id=eq.${caseId}&document_id=eq.${doc.id}`);
  const check = CHECKS.find((c) => c === doc.statement_check) ?? null;
  return { documentId: doc.id, check, rows: rows.length };
}
