// The evidence upload (Step A). The guard, the parser, the storage and the REST insert are faked. Checks: an officer
// only; the password reaches the parser and nothing else; the object is stored as uploaded; the document row is
// saved as the officer; the object is removed only when this upload made it and the row fails; every refusal is a
// code, never the service's text.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_SETTINGS } from '../../../../lib/config/app-settings';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const guard = vi.hoisted(() => ({ result: null as null | Record<string, unknown> }));
vi.mock('../../../../lib/staff/require', () => ({
  requireStaff: vi.fn(async () => guard.result),
}));

const rest = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock('../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: vi.fn(async () => rest),
}));

const parser = vi.hoisted(() => ({ parse: vi.fn() }));
vi.mock('../../../../lib/docsvc/client', () => ({
  docsvcOptionsFromEnv: () => ({ url: 'https://docsvc.example.test', secret: 'secret' }),
  parseStatement: parser.parse,
}));

const store = vi.hoisted(() => ({ ensureBucket: vi.fn(), putStatement: vi.fn(), removeStatement: vi.fn() }));
vi.mock('../../../../lib/storage/statements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../lib/storage/statements')>()),
  ensureBucket: store.ensureBucket,
  putStatement: store.putStatement,
  removeStatement: store.removeStatement,
}));

import { uploadStatement } from './upload-actions';

const CASE = '11111111-2222-3333-4444-555555555555';
const PASSWORD = 'password-for-the-synthetic-statement';
const PDF = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52]);

function form(fields: Record<string, string>, file: File | null = new File([PDF], 'statement.pdf', { type: 'application/pdf' })): FormData {
  const out = new FormData();
  for (const [name, value] of Object.entries(fields)) out.set(name, value);
  if (file) out.set('file', file);
  return out;
}

async function redirectOf(work: Promise<void>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

const cleanStatement = {
  rows: [{ row_no: 1 }, { row_no: 2 }],
  skipped_rows: [{ row_no: 3 }],
  order: 'oldest_first',
  reconciled: true,
  first_mismatch_row_no: null,
  broken_row_nos: [],
  checked_links: 2,
  totals_match: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  guard.result = { status: 'ok', userId: 'officer-1', role: 'officer' };
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proj.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-for-tests');
  parser.parse.mockResolvedValue({ ok: true, statement: cleanStatement });
  store.ensureBucket.mockResolvedValue(undefined);
  store.putStatement.mockResolvedValue('created');
  store.removeStatement.mockResolvedValue(undefined);
  rest.insert.mockResolvedValue(undefined);
});

describe('the evidence upload: an officer, a checked file, a stored object, a document row', () => {
  it('someone who is not an officer is sent back before anything is read or sent', async () => {
    guard.result = { status: 'forbidden', role: 'complainant' };
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank', password: PASSWORD })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=forbidden`);
    expect(parser.parse).not.toHaveBeenCalled();
    expect(store.putStatement).not.toHaveBeenCalled();
  });

  it('a case id that is not a uuid, or an unknown kind, is refused with no call out', async () => {
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: 'nope', kind: 'bank' })))).toBe('/staff/cases/nope?upload=bad_request');
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'cash' })))).toBe(`/staff/cases/${CASE}?upload=bad_request`);
    expect(parser.parse).not.toHaveBeenCalled();
  });

  it('no file, and a file over the product limit, are refused with no call out', async () => {
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' }, null)))).toBe(`/staff/cases/${CASE}?upload=no_file`);
    const big = new File([new Uint8Array(APP_SETTINGS.statementMaxBytes + 1)], 'big.pdf', { type: 'application/pdf' });
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' }, big)))).toBe(`/staff/cases/${CASE}?upload=file_too_large`);
    expect(parser.parse).not.toHaveBeenCalled();
  });

  it('the password goes to the parser and nowhere else', async () => {
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'mpesa', password: PASSWORD })));
    expect(parser.parse).toHaveBeenCalledWith(expect.anything(), 'mpesa', expect.any(Uint8Array), PASSWORD);
    expect(JSON.stringify(store.putStatement.mock.calls)).not.toContain(PASSWORD);
    expect(JSON.stringify(rest.insert.mock.calls)).not.toContain(PASSWORD);
  });

  it('a wrong or missing password is the parser\'s code, and nothing is stored', async () => {
    parser.parse.mockResolvedValue({ ok: false, code: 'wrong_password' });
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank', password: 'x' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=wrong_password`);
    expect(store.putStatement).not.toHaveBeenCalled();
    expect(rest.insert).not.toHaveBeenCalled();
  });

  it('on success the object is stored under its hash and the row is saved as the officer', async () => {
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    const [, objectPath, bytes] = store.putStatement.mock.calls[0];
    expect(objectPath).toMatch(new RegExp(`^${CASE}/[0-9a-f]{64}\\.pdf$`));
    expect(bytes).toEqual(PDF);
    const [table, row] = rest.insert.mock.calls[0];
    expect(table).toBe('documents');
    expect(row).toMatchObject({ case_id: CASE, uploader_role: 'officer', type: 'bank_statement', readable: true, storage_path: `statements/${objectPath}` });
    expect(row.sha256).toBe(String(objectPath).slice(CASE.length + 1, -4));
    expect(to).toBe(`/staff/cases/${CASE}?upload=done&flag=ok&rows=2&skipped=1`);
  });

  it('the flag on the page comes from the parser: inconsistent when the links break', async () => {
    parser.parse.mockResolvedValue({ ok: true, statement: { ...cleanStatement, reconciled: false, broken_row_nos: [2] } });
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(to).toContain('flag=inconsistent');
  });

  it('a statement of one row is unchecked, not ok', async () => {
    parser.parse.mockResolvedValue({ ok: true, statement: { ...cleanStatement, checked_links: 0 } });
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })))).toContain('flag=unchecked');
  });

  it('the Kiswahili page comes back to the Kiswahili case page', async () => {
    const to = await redirectOf(uploadStatement(form({ lang: 'sw', caseId: CASE, kind: 'bank' })));
    expect(to.startsWith(`/sw/staff/cases/${CASE}?upload=done`)).toBe(true);
  });
});

describe('the evidence upload: a failed row never leaves a stored file behind that this upload made', () => {
  it('when the row cannot be saved, the object this upload made is removed and the page gets a code', async () => {
    rest.insert.mockRejectedValue(new Error('policy failed with a message about someone'));
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(store.removeStatement).toHaveBeenCalledTimes(1);
    expect(to).toBe(`/staff/cases/${CASE}?upload=db_failed`);
    expect(to).not.toContain('someone');
  });

  it('an object that was already there belongs to an earlier document, so it is not removed', async () => {
    store.putStatement.mockResolvedValue('exists');
    rest.insert.mockRejectedValue(new Error('boom'));
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(store.removeStatement).not.toHaveBeenCalled();
  });

  it('a storage failure is a code, and no document row is saved', async () => {
    store.putStatement.mockRejectedValue(new Error('storage said something'));
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=storage_failed`);
    expect(rest.insert).not.toHaveBeenCalled();
  });

  it('without the storage settings, the upload is refused as a storage failure before anything is written', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=storage_failed`);
    expect(store.putStatement).not.toHaveBeenCalled();
  });

  it('a parser that is not reachable is docsvc_not_available, with nothing stored', async () => {
    parser.parse.mockResolvedValue({ ok: false, code: 'docsvc_not_available' });
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=docsvc_not_available`);
    expect(store.putStatement).not.toHaveBeenCalled();
  });
});
