'use server';
// The officer's evidence upload (step A): a statement PDF is checked by the parser, stored in the private statements
// bucket as uploaded, and saved as a document row for the case, with the parser's check in statement_check. No money
// movements are created here: the officer's review that picks the direction of each row is the next step.
//
// Order: the officer is checked first; the parser checks the file (the password goes to the parser only); a document
// for the same file in the same case is looked up: if it already has rows the upload is refused as already uploaded,
// and if it has none (an earlier save stopped before its rows) the rows are saved to it, so nothing is duplicated.
// Otherwise the object is stored, the document row is saved as the officer, and its rows follow in one request.
// If the document row cannot be saved, the object is removed, but only if this upload made it. A refusal goes back
// to the page as a code. The page shows what is stored from the database, not from the address.
import { createHash } from 'node:crypto';
import { redirect } from 'next/navigation';
import { APP_SETTINGS } from '../../../../../lib/config/app-settings';
import { createRest, type Rest } from '../../../../../lib/advocate-link/rest';
import { parseStatement, docsvcOptionsFromEnv, type ParsedStatement, type StatementKind } from '../../../../../lib/docsvc/client';
import { base } from '../../../../../lib/officer/paths';
import { officerRest, OFFICER_ROLES } from '../../../../../lib/officer/server';
import { uploadFlag, type UploadCode } from '../../../../../lib/officer/upload';
import { requireStaff } from '../../../../../lib/staff/require';
import { ensureBucket, putStatement, removeStatement, statementPath, STATEMENT_BUCKET, type StorageOptions } from '../../../../../lib/storage/statements';
import type { Lang } from '../../../../../lib/i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

function storageOptions(env: NodeJS.ProcessEnv = process.env): StorageOptions | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return { url, serviceKey };
}

function kindOf(value: string): StatementKind | null {
  return value === 'mpesa' || value === 'bank' ? value : null;
}

export async function uploadStatement(formData: FormData): Promise<void> {
  const lang: Lang = field(formData, 'lang') === 'sw' ? 'sw' : 'en';
  const caseId = field(formData, 'caseId');
  const path = `${base(lang)}/cases/${caseId}`;
  const staff = await requireStaff(lang, path, OFFICER_ROLES);
  if (staff.status !== 'ok') redirect(`${path}?upload=forbidden`);

  const result = await storeStatement(formData, caseId, staff.role);
  if (!result.ok) redirect(`${path}?upload=${result.code}`);
  redirect(`${path}?upload=done`);
}

type Stored = { ok: true } | { ok: false; code: UploadCode };

async function storeStatement(formData: FormData, caseId: string, role: string): Promise<Stored> {
  if (!UUID.test(caseId)) return { ok: false, code: 'bad_request' };
  const kind = kindOf(field(formData, 'kind'));
  if (!kind) return { ok: false, code: 'bad_request' };

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { ok: false, code: 'no_file' };
  if (file.size > APP_SETTINGS.statementMaxBytes) return { ok: false, code: 'file_too_large' };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const password = field(formData, 'password') || null;

  // The parser sees the password; nothing else does, and nothing below logs or returns it.
  const parsed = await parseStatement(docsvcOptionsFromEnv(), kind, bytes, password);
  if (!parsed.ok) return { ok: false, code: parsed.code };

  const storage = storageOptions();
  if (!storage) return { ok: false, code: 'storage_failed' };
  const service = createRest({ url: storage.url, serviceKey: storage.serviceKey });

  // The same file again, in the same case: refused if it already has rows, completed if an earlier save stopped
  // before its rows. Either way no second document row is made.
  let rest: Rest;
  try {
    rest = await officerRest();
    const same = await rest.select('documents', `select=id&case_id=eq.${caseId}&sha256=eq.${sha256}&order=created_at.asc&limit=1`);
    const existingId = same[0]?.id;
    if (typeof existingId === 'string' && UUID.test(existingId)) {
      const rows = await rest.select('extracted_transactions', `select=id&document_id=eq.${existingId}&limit=1`);
      if (rows.length > 0) return { ok: false, code: 'already_uploaded' };
      return await saveRows(service, caseId, existingId, parsed.statement);
    }
  } catch {
    return { ok: false, code: 'db_failed' };
  }

  // A new file: store the bytes as uploaded, then save the document row as the officer.
  const objectPath = statementPath(caseId, sha256);
  let created: boolean;
  try {
    await ensureBucket(storage);
    created = (await putStatement(storage, objectPath, bytes)) === 'created';
  } catch {
    return { ok: false, code: 'storage_failed' };
  }

  // The officer may not set the id (the grant covers the other columns), so the database's id comes back.
  let documentId: string;
  try {
    if (!rest.insertReturning) throw new RangeError('the database client cannot return the saved row');
    const saved = await rest.insertReturning('documents', {
      case_id: caseId,
      uploader_role: role,
      type: kind === 'mpesa' ? 'mpesa_statement' : 'bank_statement',
      storage_path: `${STATEMENT_BUCKET}/${objectPath}`,
      sha256,
      readable: true,
      // The parser's own check, set once here: nothing updates it afterwards.
      statement_check: uploadFlag(parsed.statement),
    });
    if (typeof saved.id !== 'string' || !UUID.test(saved.id)) throw new RangeError('no document id');
    documentId = saved.id;
  } catch {
    if (created) await removeStatement(storage, objectPath).catch(() => undefined);
    return { ok: false, code: 'db_failed' };
  }

  return saveRows(service, caseId, documentId, parsed.statement);
}

/**
 * The rows the parser read, saved in one request. Officers have no insert grant on this table, so the server writes
 * it with the service key, after the officer check. A failure leaves the document with no rows: it shows as not
 * reviewed yet, and a second upload of the same file completes it instead of duplicating it.
 */
async function saveRows(service: Rest, caseId: string, documentId: string, statement: ParsedStatement): Promise<Stored> {
  if (statement.rows.length === 0) return { ok: true };
  try {
    if (!service.insertMany) throw new RangeError('the database client cannot insert a batch');
    await service.insertMany('extracted_transactions', statement.rows.map((row) => ({
      case_id: caseId,
      document_id: documentId,
      row_no: row.row_no,
      receipt_no: row.receipt_no,
      occurred_on: row.occurred_on,
      completed_at: row.completed_at,
      details: row.details,
      paid_in_cents: row.paid_in_cents,
      withdrawn_cents: row.withdrawn_cents,
      balance_cents: row.balance_cents,
      counterparty: row.counterparty,
    })));
    return { ok: true };
  } catch {
    return { ok: false, code: 'db_failed' };
  }
}
