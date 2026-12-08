// Statement PDFs, kept in one private Supabase Storage bucket. Only server code calls this, with the service key;
// the bucket is not public, and a viewer gets a short-lived signed link (APP_SETTINGS.statementLinkSeconds). The
// PDF is stored as uploaded, still password-protected. Nothing here ever stores or returns the statement password.
import { APP_SETTINGS } from '../config/app-settings';

export const STATEMENT_BUCKET = 'statements';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** A refusal with a code. The message is the code only: the storage service's own text is never shown. */
export class StorageError extends Error {
  constructor(readonly code: 'storage_failed') {
    super(code);
    this.name = 'StorageError';
  }
}

export interface StorageOptions {
  url: string; // NEXT_PUBLIC_SUPABASE_URL
  serviceKey: string; // SUPABASE_SERVICE_ROLE_KEY
  fetch?: typeof fetch;
}

/** The object path in the bucket: <case id>/<sha-256 of the file>.pdf. Refuses anything else. */
export function statementPath(caseId: string, sha256: string): string {
  if (!UUID.test(caseId) || !SHA256.test(sha256)) throw new RangeError('Invalid statement path');
  return `${caseId}/${sha256}.pdf`;
}

function base(options: StorageOptions): string {
  return `${options.url.replace(/\/+$/, '')}/storage/v1`;
}

function headers(options: StorageOptions, extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: options.serviceKey, Authorization: `Bearer ${options.serviceKey}`, ...extra };
}

async function call(options: StorageOptions, url: string, init: RequestInit): Promise<Response> {
  const fetchFn = options.fetch ?? fetch;
  try {
    return await fetchFn(url, init);
  } catch {
    throw new StorageError('storage_failed');
  }
}

/**
 * Makes the bucket if it is not there, and leaves it alone if it is. Private: `public: false`.
 * Safe to call on every upload.
 */
export async function ensureBucket(options: StorageOptions): Promise<void> {
  const found = await call(options, `${base(options)}/bucket/${STATEMENT_BUCKET}`, { method: 'GET', headers: headers(options) });
  if (found.ok) return;
  if (found.status !== 400 && found.status !== 404) throw new StorageError('storage_failed');
  const made = await call(options, `${base(options)}/bucket`, {
    method: 'POST',
    headers: headers(options, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: STATEMENT_BUCKET, name: STATEMENT_BUCKET, public: false }),
  });
  if (!made.ok) throw new StorageError('storage_failed');
}

/**
 * Stores the bytes at `path`. Returns 'created' when this call made the object, and 'exists' when an object with
 * this path (the same bytes, for the same case) was already there. Only 'created' may be removed again on failure:
 * an 'exists' object belongs to an earlier document.
 */
export async function putStatement(options: StorageOptions, path: string, bytes: Uint8Array): Promise<'created' | 'exists'> {
  const response = await call(options, `${base(options)}/object/${STATEMENT_BUCKET}/${path}`, {
    method: 'POST',
    headers: headers(options, { 'Content-Type': 'application/pdf', 'x-upsert': 'false' }),
    body: bytes as RequestInit['body'],
  });
  if (response.ok) return 'created';
  if (response.status === 409) return 'exists';
  throw new StorageError('storage_failed');
}

/** Removes an object this upload made, when its document row could not be saved. */
export async function removeStatement(options: StorageOptions, path: string): Promise<void> {
  const response = await call(options, `${base(options)}/object/${STATEMENT_BUCKET}`, {
    method: 'DELETE',
    headers: headers(options, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: [path] }),
  });
  if (!response.ok) throw new StorageError('storage_failed');
}

/** A link to view a stored statement, valid for APP_SETTINGS.statementLinkSeconds. Never kept; ask again. */
export async function signedStatementUrl(options: StorageOptions, path: string): Promise<string> {
  const response = await call(options, `${base(options)}/object/sign/${STATEMENT_BUCKET}/${path}`, {
    method: 'POST',
    headers: headers(options, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ expiresIn: APP_SETTINGS.statementLinkSeconds }),
  });
  if (!response.ok) throw new StorageError('storage_failed');
  const body = (await response.json().catch(() => null)) as { signedURL?: unknown } | null;
  if (typeof body?.signedURL !== 'string' || !body.signedURL.startsWith('/')) throw new StorageError('storage_failed');
  return `${base(options)}${body.signedURL}`;
}
