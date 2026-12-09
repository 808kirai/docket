// The evidence upload (step A). The guard, the parser, the storage and both REST clients are faked. Checks: an officer
// only; the password reaches the parser and nothing else; the object is stored as uploaded; the document row carries
// the parser's check, and its id comes back from the database; the parsed rows are saved in one request by the server;
// the same file in the same case is refused when it already has rows, and completed (not duplicated) when it does not;
// the object is removed only when this upload made it and the document row fails; every refusal is a code, and the
// success redirect carries no result: what is on file is read from the database.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_SETTINGS } from '../../../../../lib/config/app-settings';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const guard = vi.hoisted(() => ({ result: null as null | Record<string, unknown> }));
vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: vi.fn(async () => guard.result),
}));

// The officer's own client: documents (select, insertReturning). The server's client: extracted_transactions (insertMany).
const rest = vi.hoisted(() => ({ select: vi.fn(), insertReturning: vi.fn() }));
const service = vi.hoisted(() => ({ insertMany: vi.fn() }));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: vi.fn(async () => rest),
}));
vi.mock('../../../../../lib/advocate-link/rest', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/advocate-link/rest')>()),
  createRest: vi.fn(() => service),
}));

const parser = vi.hoisted(() => ({ parse: vi.fn() }));
vi.mock('../../../../../lib/docsvc/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/docsvc/client')>()),
  docsvcOptionsFromEnv: () => ({ url: 'https://docsvc.example.test', secret: 'secret' }),
  parseStatement: parser.parse,
}));

const store = vi.hoisted(() => ({ ensureBucket: vi.fn(), putStatement: vi.fn(), removeStatement: vi.fn() }));
vi.mock('../../../../../lib/storage/statements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/storage/statements')>()),
  ensureBucket: store.ensureBucket,
  putStatement: store.putStatement,
  removeStatement: store.removeStatement,
}));

import { createHash } from 'node:crypto';
import { uploadStatement } from './upload-actions';

const CASE = '11111111-2222-3333-4444-555555555555';
const DOC = '66666666-7777-8888-9999-000000000000';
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

function statementRow(rowNo: number, paidIn: number, withdrawn: number) {
  return {
    row_no: rowNo,
    receipt_no: `RC${rowNo}`,
    occurred_on: '2026-12-02',
    completed_at: null,
    details: 'Transfer',
    status: 'Completed',
    paid_in_cents: paidIn,
    withdrawn_cents: withdrawn,
    balance_cents: 1000,
    counterparty: null,
  };
}

const cleanStatement = {
  rows: [statementRow(1, 450000, 0), statementRow(2, 0, 20000)],
  skipped_rows: [statementRow(3, 0, 0)],
  order: 'oldest_first',
  reconciled: true,
  first_mismatch_row_no: null,
  broken_row_nos: [],
  checked_links: 2,
  totals_match: true,
};

/** What the database holds for this case's file: an existing document id (or none) and its saved rows. */
let onFile: { documentId: string | null; rows: number };

beforeEach(() => {
  vi.clearAllMocks();
  guard.result = { status: 'ok', userId: 'officer-1', role: 'officer' };
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proj.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-for-tests');
  parser.parse.mockResolvedValue({ ok: true, statement: cleanStatement });
  store.ensureBucket.mockResolvedValue(undefined);
  store.putStatement.mockResolvedValue('created');
  store.removeStatement.mockResolvedValue(undefined);
  onFile = { documentId: null, rows: 0 };
  rest.select.mockImplementation(async (table: string) => {
    if (table === 'documents') return onFile.documentId ? [{ id: onFile.documentId }] : [];
    if (table === 'extracted_transactions') return Array.from({ length: onFile.rows }, (_, i) => ({ id: `r${i}` }));
    return [];
  });
  rest.insertReturning.mockResolvedValue({ id: DOC });
  service.insertMany.mockResolvedValue(undefined);
});

describe('the evidence upload: an officer, a checked file, a stored object, a document row, its rows', () => {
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

  it('no file is refused with no call out', async () => {
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' }, null)))).toBe(`/staff/cases/${CASE}?upload=no_file`);
    expect(parser.parse).not.toHaveBeenCalled();
  });

  it('a file over the product cap is refused as file_too_large before the parser, the storage or the database', async () => {
    const big = new File([new Uint8Array(APP_SETTINGS.statementMaxBytes + 1)], 'big.pdf', { type: 'application/pdf' });
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' }, big)));
    expect(to).toBe(`/staff/cases/${CASE}?upload=file_too_large`);
    expect(parser.parse).not.toHaveBeenCalled();
    expect(store.putStatement).not.toHaveBeenCalled();
    expect(rest.insertReturning).not.toHaveBeenCalled();
  });

  it('the password goes to the parser and nowhere else', async () => {
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'mpesa', password: PASSWORD })));
    expect(parser.parse).toHaveBeenCalledWith(expect.anything(), 'mpesa', expect.any(Uint8Array), PASSWORD);
    expect(JSON.stringify(store.putStatement.mock.calls)).not.toContain(PASSWORD);
    expect(JSON.stringify(rest.insertReturning.mock.calls)).not.toContain(PASSWORD);
    expect(JSON.stringify(service.insertMany.mock.calls)).not.toContain(PASSWORD);
  });

  it('a wrong or missing password is the parser\'s code, and nothing is stored', async () => {
    parser.parse.mockResolvedValue({ ok: false, code: 'wrong_password' });
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank', password: 'x' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=wrong_password`);
    expect(store.putStatement).not.toHaveBeenCalled();
    expect(rest.insertReturning).not.toHaveBeenCalled();
  });

  it('a new file: the object is stored under its hash, and the document row carries the parser\'s check and no id of its own', async () => {
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    const [, objectPath, bytes] = store.putStatement.mock.calls[0];
    expect(objectPath).toMatch(new RegExp(`^${CASE}/[0-9a-f]{64}\\.pdf$`));
    expect(bytes).toEqual(PDF);
    const [table, row] = rest.insertReturning.mock.calls[0];
    expect(table).toBe('documents');
    expect(row).toMatchObject({
      case_id: CASE, uploader_role: 'officer', type: 'bank_statement', readable: true,
      storage_path: `statements/${objectPath}`, statement_check: 'ok',
    });
    expect(row).not.toHaveProperty('id');
    expect(row.sha256).toBe(String(objectPath).slice(CASE.length + 1, -4));
    expect(to).toBe(`/staff/cases/${CASE}?upload=done`);
  });

  it('the parsed rows are saved in one request, each with the document id that came back from the database', async () => {
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(service.insertMany).toHaveBeenCalledTimes(1);
    const [table, rows] = service.insertMany.mock.calls[0];
    expect(table).toBe('extracted_transactions');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ case_id: CASE, document_id: DOC, row_no: 1, paid_in_cents: 450000, withdrawn_cents: 0 });
    expect(rows[1]).toMatchObject({ document_id: DOC, row_no: 2, paid_in_cents: 0, withdrawn_cents: 20000 });
  });

  it('the check stored is the parser\'s: inconsistent when the links break, unchecked for a statement of one row', async () => {
    parser.parse.mockResolvedValue({ ok: true, statement: { ...cleanStatement, reconciled: false, broken_row_nos: [2] } });
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(rest.insertReturning.mock.calls[0][1]).toMatchObject({ statement_check: 'inconsistent' });

    parser.parse.mockResolvedValue({ ok: true, statement: { ...cleanStatement, checked_links: 0 } });
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(rest.insertReturning.mock.calls[1][1]).toMatchObject({ statement_check: 'unchecked' });
  });

  it('a statement with no money rows saves no rows, and the document still records its check', async () => {
    parser.parse.mockResolvedValue({ ok: true, statement: { ...cleanStatement, rows: [] } });
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(service.insertMany).not.toHaveBeenCalled();
    expect(rest.insertReturning.mock.calls[0][1]).toHaveProperty('statement_check');
  });

  it('the Kiswahili page comes back to the Kiswahili case page', async () => {
    const to = await redirectOf(uploadStatement(form({ lang: 'sw', caseId: CASE, kind: 'bank' })));
    expect(to).toBe(`/sw/staff/cases/${CASE}?upload=done`);
  });
});

describe('the evidence upload: each check the rows and the document rely on', () => {
  it('the document type follows the kind: an M-Pesa file is an M-Pesa statement, a bank file a bank statement', async () => {
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'mpesa' })));
    expect(rest.insertReturning.mock.calls[0][1]).toMatchObject({ type: 'mpesa_statement' });
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(rest.insertReturning.mock.calls[1][1]).toMatchObject({ type: 'bank_statement' });
  });

  it('the uploader role is the signed-in role: a senior officer\'s upload says senior_officer', async () => {
    guard.result = { status: 'ok', userId: 'senior-1', role: 'senior_officer' };
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(rest.insertReturning.mock.calls[0][1]).toMatchObject({ uploader_role: 'senior_officer' });
  });

  it('the same-file lookup asks for this case and this file\'s hash, and for nothing else', async () => {
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    const sha = createHash('sha256').update(PDF).digest('hex');
    const lookup = rest.select.mock.calls.find((call) => call[0] === 'documents');
    expect(lookup?.[1]).toContain(`case_id=eq.${CASE}`);
    expect(lookup?.[1]).toContain(`sha256=eq.${sha}`);
  });

  it('a zero-byte file is no_file, and the parser is not called', async () => {
    const empty = new File([], 'empty.pdf', { type: 'application/pdf' });
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' }, empty)))).toBe(`/staff/cases/${CASE}?upload=no_file`);
    expect(parser.parse).not.toHaveBeenCalled();
  });
});

describe('the evidence upload: the same file is never saved twice in one case', () => {
  it('a file already on file with its rows is refused as already_uploaded, and nothing is stored or saved', async () => {
    onFile = { documentId: DOC, rows: 2 };
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=already_uploaded`);
    expect(store.putStatement).not.toHaveBeenCalled();
    expect(rest.insertReturning).not.toHaveBeenCalled();
    expect(service.insertMany).not.toHaveBeenCalled();
  });

  it('a file on file with no rows (an earlier save stopped) gets its rows, and no second document row', async () => {
    onFile = { documentId: DOC, rows: 0 };
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=done`);
    expect(store.putStatement).not.toHaveBeenCalled();
    expect(rest.insertReturning).not.toHaveBeenCalled();
    expect(service.insertMany).toHaveBeenCalledTimes(1);
    expect(service.insertMany.mock.calls[0][1][0]).toMatchObject({ document_id: DOC });
  });

  it('the retry after a failed rows write completes the same document, not a new one', async () => {
    service.insertMany.mockRejectedValueOnce(new Error('rows failed with some detail'));
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })))).toBe(`/staff/cases/${CASE}?upload=db_failed`);
    expect(rest.insertReturning).toHaveBeenCalledTimes(1);

    // The document now exists (the first save made it) and has no rows: the second upload completes it.
    onFile = { documentId: DOC, rows: 0 };
    expect(await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })))).toBe(`/staff/cases/${CASE}?upload=done`);
    expect(rest.insertReturning).toHaveBeenCalledTimes(1);
    expect(service.insertMany).toHaveBeenCalledTimes(2);
    expect(store.removeStatement).not.toHaveBeenCalled();
  });
});

describe('the evidence upload: a failed write never leaves a stored file behind that this upload made', () => {
  it('when the document row cannot be saved, the object this upload made is removed and the page gets a code', async () => {
    rest.insertReturning.mockRejectedValue(new Error('policy failed with a message about someone'));
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(store.removeStatement).toHaveBeenCalledTimes(1);
    expect(service.insertMany).not.toHaveBeenCalled();
    expect(to).toBe(`/staff/cases/${CASE}?upload=db_failed`);
    expect(to).not.toContain('someone');
  });

  it('an object that was already there belongs to an earlier document, so it is not removed', async () => {
    store.putStatement.mockResolvedValue('exists');
    rest.insertReturning.mockRejectedValue(new Error('boom'));
    await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(store.removeStatement).not.toHaveBeenCalled();
  });

  it('a storage failure is a code, and no document row is saved', async () => {
    store.putStatement.mockRejectedValue(new Error('storage said something'));
    const to = await redirectOf(uploadStatement(form({ lang: 'en', caseId: CASE, kind: 'bank' })));
    expect(to).toBe(`/staff/cases/${CASE}?upload=storage_failed`);
    expect(rest.insertReturning).not.toHaveBeenCalled();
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
