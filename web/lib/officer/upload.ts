// What the evidence upload shows: the message for a refusal code, and the flag for a parsed statement. The flag is
// read from the parser's own reconciliation fields (docsvc ParseResult); nothing here adds up money.
import type { MessageKey } from '../i18n';
import type { DocsvcCode } from '../docsvc/client';
import type { ParsedStatement } from '../docsvc/client';

export type UploadCode = DocsvcCode | 'file_too_large' | 'storage_failed' | 'db_failed' | 'forbidden' | 'no_file' | 'bad_request';
export type UploadFlag = 'ok' | 'inconsistent' | 'unchecked';

const CODE_MESSAGE: Record<UploadCode, MessageKey> = {
  password_needed: 'officer.upload.error.password_needed',
  wrong_password: 'officer.upload.error.wrong_password',
  not_a_pdf: 'officer.upload.error.unreadable',
  file_too_large: 'officer.upload.error.file_too_large',
  too_many_pages: 'officer.upload.error.unreadable',
  no_text_layer: 'officer.upload.error.unreadable',
  layout_not_recognised: 'officer.upload.error.unreadable',
  parse_timeout: 'officer.upload.error.unreadable',
  internal_error: 'officer.upload.error.generic',
  docsvc_not_available: 'officer.upload.error.unavailable',
  docsvc_failed: 'officer.upload.error.generic',
  storage_failed: 'officer.upload.error.generic',
  db_failed: 'officer.upload.error.generic',
  forbidden: 'officer.upload.error.generic',
  no_file: 'officer.upload.error.no_file',
  bad_request: 'officer.upload.error.generic',
};

export const uploadErrorKey = (code: UploadCode): MessageKey => CODE_MESSAGE[code];

const UPLOAD_CODES = Object.keys(CODE_MESSAGE) as UploadCode[];

/** The `upload` query value a page was sent back with, or null when it is not one of ours. */
export function uploadCodeOf(value: string | null | undefined): UploadCode | null {
  return UPLOAD_CODES.find((code) => code === value) ?? null;
}

/**
 * The flag for a parsed statement, from the parser's own checks. "inconsistent": the balances do not follow from
 * the rows, or the printed totals disagree with the rows. "unchecked": nothing could be compared (a statement of
 * one row). Otherwise "ok", which means "no break found", not "verified".
 */
export function uploadFlag(statement: Pick<ParsedStatement, 'reconciled' | 'totals_match' | 'checked_links'>): UploadFlag {
  if (!statement.reconciled || statement.totals_match === false) return 'inconsistent';
  if (statement.checked_links === 0) return 'unchecked';
  return 'ok';
}

/** What the page shows after an upload, read from its query string. */
export type UploadStatus =
  | { kind: 'done'; flag: UploadFlag; rows: number; skipped: number }
  | { kind: 'error'; code: UploadCode };

const FLAGS: readonly UploadFlag[] = ['ok', 'inconsistent', 'unchecked'];
const COUNT = /^(0|[1-9][0-9]{0,6})$/;

export function uploadStatusOf(query: { upload?: string; flag?: string; rows?: string; skipped?: string }): UploadStatus | null {
  if (query.upload === 'done') {
    const flag = FLAGS.find((f) => f === query.flag);
    if (!flag || !COUNT.test(query.rows ?? '') || !COUNT.test(query.skipped ?? '')) return null;
    return { kind: 'done', flag, rows: Number(query.rows), skipped: Number(query.skipped) };
  }
  const code = uploadCodeOf(query.upload);
  return code ? { kind: 'error', code } : null;
}

export const FLAG_KEY: Record<UploadFlag, MessageKey> = {
  ok: 'officer.upload.flag.ok',
  inconsistent: 'officer.upload.flag.inconsistent',
  unchecked: 'officer.upload.flag.unchecked',
};
