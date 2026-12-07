'use server';
// The officer's evidence upload (Step A): a statement PDF is checked by the parser, stored in the private
// statements bucket as uploaded, and saved as a document row for the case. No money movements are created here:
// the officer's review that picks the direction of each row is the next step.
//
// Order: the officer is checked first; the parser checks the file (the password goes to the parser only); the
// object is stored; the document row is saved as the officer (officer_insert policy). If the row cannot be saved,
// the object is removed, but only if this upload made it. A refusal goes back to the page as a code.
import { createHash } from 'node:crypto';
import { redirect } from 'next/navigation';
import { APP_SETTINGS } from '../../../../lib/config/app-settings';
import { createRest } from '../../../../lib/advocate-link/rest';
import { parseStatement, docsvcOptionsFromEnv, type StatementKind } from '../../../../lib/docsvc/client';
import { base } from '../../../../lib/officer/paths';
import { officerRest, OFFICER_ROLES } from '../../../../lib/officer/server';
import { uploadFlag, type UploadCode } from '../../../../lib/officer/upload';
import { requireStaff } from '../../../../lib/staff/require';
import { ensureBucket, putStatement, removeStatement, statementPath, STATEMENT_BUCKET, type StorageOptions } from '../../../../lib/storage/statements';
import type { Lang } from '../../../../lib/i18n';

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
  redirect(`${path}?upload=done&flag=${result.flag}&rows=${result.rows}&skipped=${result.skipped}`);
}

type Stored = { ok: true; flag: string; rows: number; skipped: number } | { ok: false; code: UploadCode };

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
    const rest = await officerRest();
    if (!rest.insertReturning) throw new RangeError('the database client cannot return the saved row');
    const saved = await rest.insertReturning('documents', {
      case_id: caseId,
      uploader_role: role,
      type: kind === 'mpesa' ? 'mpesa_statement' : 'bank_statement',
      storage_path: `${STATEMENT_BUCKET}/${objectPath}`,
      sha256,
      readable: true,
    });
    if (typeof saved.id !== 'string' || !UUID.test(saved.id)) throw new RangeError('no document id');
    documentId = saved.id;
  } catch {
    if (created) await removeStatement(storage, objectPath).catch(() => undefined);
    return { ok: false, code: 'db_failed' };
  }

  // The rows the parser read, saved in one request. Officers have no insert grant on this table, so the server
  // writes it with the service key, after the officer check above. A failure here leaves the document with no
  // rows: it shows as "not reviewed yet", and nothing counts.
  if (parsed.statement.rows.length > 0) {
    try {
      const service = createRest({ url: storage.url, serviceKey: storage.serviceKey });
      if (!service.insertMany) throw new RangeError('the database client cannot insert a batch');
      await service.insertMany('extracted_transactions', parsed.statement.rows.map((row) => ({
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
    } catch {
      return { ok: false, code: 'db_failed' };
    }
  }

  return {
    ok: true,
    flag: uploadFlag(parsed.statement),
    rows: parsed.statement.rows.length,
    skipped: parsed.statement.skipped_rows.length,
  };
}
