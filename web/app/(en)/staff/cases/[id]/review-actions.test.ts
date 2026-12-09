// The officer's statement review (step B). The guard and the officer's REST client are faked; the ledger rule is real.
// Checks: an officer only; nothing is picked for the officer; a ticked row with no direction, or with both or
// neither column, is refused by number; a row already saved is refused; the movements go in one request, as the
// officer, with the document and row links; unticked rows are not saved; a failure is a code, never the text.
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const rest = vi.hoisted(() => ({
  select: vi.fn(),
  insertMany: vi.fn(),
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: vi.fn(async () => rest),
}));

vi.mock('../../../../../lib/advocate-link/rest', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../lib/advocate-link/rest')>()),
  createRest: vi.fn(),
}));

import { createRest, DuplicateRowError } from '../../../../../lib/advocate-link/rest';
import { saveReview } from './review-actions';

const CASE = '11111111-2222-3333-4444-555555555555';
const DOC = '66666666-7777-8888-9999-000000000000';
const OFFICER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const TX = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

function form(fields: Record<string, string>): FormData {
  const out = new FormData();
  for (const [name, value] of Object.entries(fields)) out.set(name, value);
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

const extracted = [
  { id: TX(1), row_no: 1, occurred_on: '2026-12-01', paid_in_cents: 450000, withdrawn_cents: 0 },
  { id: TX(2), row_no: 2, occurred_on: '2026-12-02', paid_in_cents: 0, withdrawn_cents: 20000 },
  { id: TX(3), row_no: 3, occurred_on: '2026-12-03', paid_in_cents: 0, withdrawn_cents: 0 },
];

function base(extra: Record<string, string> = {}): Record<string, string> {
  return { lang: 'en', caseId: CASE, documentId: DOC, ...extra };
}

beforeEach(() => {
  vi.clearAllMocks();
  guard.result = { status: 'ok', userId: OFFICER, role: 'officer' };
  rest.select.mockImplementation(async (table: string) => {
    if (table === 'extracted_transactions') return extracted;
    if (table === 'money_movements') return [];
    return [];
  });
  rest.insertMany.mockResolvedValue(undefined);
});

describe('the statement review: an officer, only what is ticked, a direction for each', () => {
  it('someone who is not an officer is sent back before anything is read', async () => {
    guard.result = { status: 'forbidden', role: 'complainant' };
    expect(await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate' }))))).toBe(`/staff/cases/${CASE}?review=forbidden`);
    expect(rest.select).not.toHaveBeenCalled();
    expect(rest.insertMany).not.toHaveBeenCalled();
  });

  it('ids that are not uuids are refused with no read or write', async () => {
    expect(await redirectOf(saveReview(form({ lang: 'en', caseId: 'nope', documentId: DOC, pick_1: '1', dir_1: 'client_to_advocate' })))).toBe('/staff/cases/nope?review=bad_request');
    expect(rest.insertMany).not.toHaveBeenCalled();
  });

  it('nothing ticked is refused: nothing is picked for the officer', async () => {
    expect(await redirectOf(saveReview(form(base())))).toBe(`/staff/cases/${CASE}?review=none_picked`);
    expect(rest.insertMany).not.toHaveBeenCalled();
  });

  it('a ticked row with no direction is refused, and the page names the row', async () => {
    expect(await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: '' }))))).toBe(`/staff/cases/${CASE}?review=direction_missing&row=1`);
    expect(rest.insertMany).not.toHaveBeenCalled();
  });

  it('a direction that is not one of the four is refused the same way', async () => {
    expect(await redirectOf(saveReview(form(base({ pick_2: '1', dir_2: 'cash_to_moon' }))))).toBe(`/staff/cases/${CASE}?review=direction_missing&row=2`);
  });

  it('a ticked row that is both paid in and withdrawn is refused by number, nothing is saved', async () => {
    rest.select.mockImplementation(async (table: string) => table === 'extracted_transactions'
      ? [{ id: TX(9), row_no: 9, occurred_on: '2026-12-01', paid_in_cents: 5, withdrawn_cents: 5 }]
      : []);
    expect(await redirectOf(saveReview(form(base({ pick_9: '1', dir_9: 'client_to_advocate' }))))).toBe(`/staff/cases/${CASE}?review=invalid_row&row=9`);
    expect(rest.insertMany).not.toHaveBeenCalled();
  });

  it('a row already saved for this document is refused, and nothing is counted twice', async () => {
    rest.select.mockImplementation(async (table: string) => table === 'extracted_transactions'
      ? extracted
      : [{ source_ref: `doc:${DOC}#row:1` }]);
    expect(await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate' }))))).toBe(`/staff/cases/${CASE}?review=already_saved`);
    expect(rest.insertMany).not.toHaveBeenCalled();
  });

  it('the picked rows go in one request, as the officer, with their document and row links', async () => {
    const to = await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate', pick_2: '1', dir_2: 'advocate_to_client' }))));
    expect(rest.insertMany).toHaveBeenCalledTimes(1);
    const [table, movements] = rest.insertMany.mock.calls[0];
    expect(table).toBe('money_movements');
    expect(movements).toEqual([
      {
        case_id: CASE,
        transaction_id: TX(1),
        direction: 'client_to_advocate',
        amount_cents: 450000,
        occurred_on: '2026-12-01',
        source_ref: `doc:${DOC}#row:1`,
        entered_by: OFFICER,
      },
      {
        case_id: CASE,
        transaction_id: TX(2),
        direction: 'advocate_to_client',
        amount_cents: 20000,
        occurred_on: '2026-12-02',
        source_ref: `doc:${DOC}#row:2`,
        entered_by: OFFICER,
      },
    ]);
    expect(to).toBe(`/staff/cases/${CASE}?review=saved&saved=2`);
  });

  it('an unticked row is not saved, even when it has a direction', async () => {
    await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate', dir_2: 'advocate_to_client' }))));
    const [, movements] = rest.insertMany.mock.calls[0];
    expect(movements).toHaveLength(1);
    expect(movements[0].source_ref).toBe(`doc:${DOC}#row:1`);
  });

  it('the saved movements are in row order, whatever order the rows were ticked in', async () => {
    // Row 2 is ticked before row 1: the movements still go in row order, so the ledger reads as the statement does.
    const ticked = new FormData();
    for (const [name, value] of Object.entries({ lang: 'en', caseId: CASE, documentId: DOC, pick_2: '1', dir_2: 'advocate_to_client', pick_1: '1', dir_1: 'client_to_advocate' })) {
      ticked.append(name, value);
    }
    await redirectOf(saveReview(ticked));
    const [, movements] = rest.insertMany.mock.calls[0];
    expect(movements.map((m: { source_ref: string }) => m.source_ref)).toEqual([`doc:${DOC}#row:1`, `doc:${DOC}#row:2`]);
  });

  it('the movements are written by the officer\'s own client, and the server-key client is never built', async () => {
    await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate' }))));
    expect(rest.insertMany).toHaveBeenCalledTimes(1);
    expect(createRest).not.toHaveBeenCalled();
  });
});

describe('the statement review reads every row of the statement, not the first page', () => {
  it('a row on the second page (offset 1000) can be picked and is saved', async () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({ id: TX(i + 1), row_no: i + 1, occurred_on: '2026-12-01', paid_in_cents: 100, withdrawn_cents: 0 }));
    const tail = [1001, 1002, 1003].map((n) => ({ id: TX(n), row_no: n, occurred_on: '2026-12-02', paid_in_cents: 0, withdrawn_cents: 700 }));
    rest.select.mockImplementation(async (table: string, query: string) => {
      if (table !== 'extracted_transactions') return [];
      const offset = Number(/offset=(\d+)/.exec(query)?.[1] ?? 0);
      const limit = Math.min(Number(/limit=(\d+)/.exec(query)?.[1] ?? 1000), 1000);
      return [...many, ...tail].slice(offset, offset + limit);
    });
    const to = await redirectOf(saveReview(form(base({ pick_1002: '1', dir_1002: 'advocate_to_client' }))));
    expect(to).toBe(`/staff/cases/${CASE}?review=saved&saved=1`);
    const [, movements] = rest.insertMany.mock.calls[0];
    expect(movements).toEqual([expect.objectContaining({ source_ref: `doc:${DOC}#row:1002`, amount_cents: 700, direction: 'advocate_to_client' })]);
    const reads = rest.select.mock.calls.filter((c) => c[0] === 'extracted_transactions').map((c) => c[1] as string);
    expect(reads.every((q) => q.includes('order=row_no.asc'))).toBe(true);
    expect(reads.some((q) => q.includes('offset=1000'))).toBe(true);
  });
});

describe('the statement review: a failure is a code, and nothing partial is saved', () => {
  it('a failed insert is db_failed, and the database text is not shown', async () => {
    rest.insertMany.mockRejectedValue(new Error('policy failed for someone with detail'));
    const to = await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate' }))));
    expect(rest.insertMany).toHaveBeenCalledTimes(1);
    expect(to).toBe(`/staff/cases/${CASE}?review=db_failed`);
    expect(to).not.toContain('someone');
  });

  it('a unique violation at the insert (saved by a double click or another officer) is already_saved, not a fault', async () => {
    // The pre-check saw nothing; the database's unique index on statement rows refused the batch.
    rest.insertMany.mockRejectedValue(new DuplicateRowError());
    const to = await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate', pick_2: '1', dir_2: 'advocate_to_client' }))));
    expect(rest.insertMany).toHaveBeenCalledTimes(1);
    expect(to).toBe(`/staff/cases/${CASE}?review=already_saved`);
  });

  it('a failed read is db_failed with nothing written', async () => {
    rest.select.mockRejectedValue(new Error('read failed'));
    expect(await redirectOf(saveReview(form(base({ pick_1: '1', dir_1: 'client_to_advocate' }))))).toBe(`/staff/cases/${CASE}?review=db_failed`);
    expect(rest.insertMany).not.toHaveBeenCalled();
  });
});
