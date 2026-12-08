import { describe, expect, it, vi } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { storedStatement } from './upload-state';

const CASE = '11111111-2222-3333-4444-555555555555';
const DOC = '66666666-7777-8888-9999-000000000000';

function fakeRest(docs: Record<string, unknown>[], rows: Record<string, unknown>[]) {
  const select = vi.fn(async (table: string, _query: string) => (table === 'documents' ? docs : rows));
  return { rest: { select, insert: vi.fn(), rpc: vi.fn() } as unknown as Rest, select };
}

describe('what is on file for a case, from the database', () => {
  it('the latest statement, its stored check, and how many of its rows are saved', async () => {
    const { rest, select } = fakeRest(
      [{ id: DOC, statement_check: 'inconsistent' }],
      [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }],
    );
    expect(await storedStatement(rest, CASE)).toEqual({ documentId: DOC, check: 'inconsistent', rows: 3 });
    expect(select.mock.calls[0][1]).toContain(`case_id=eq.${CASE}`);
    expect(select.mock.calls[1][1]).toContain(`document_id=eq.${DOC}`);
  });

  it('no statement on file is null', async () => {
    const { rest } = fakeRest([], []);
    expect(await storedStatement(rest, CASE)).toBeNull();
  });

  it('a document saved before the check was recorded has no check, and zero rows is shown as zero', async () => {
    const { rest } = fakeRest([{ id: DOC, statement_check: null }], []);
    expect(await storedStatement(rest, CASE)).toEqual({ documentId: DOC, check: null, rows: 0 });
  });

  it('a check that is not one of the three is not shown', async () => {
    const { rest } = fakeRest([{ id: DOC, statement_check: 'verified' }], []);
    expect((await storedStatement(rest, CASE))?.check).toBeNull();
  });

  it('asks for the latest statement first, and only for the two statement types', async () => {
    const { rest, select } = fakeRest([{ id: DOC, statement_check: 'ok' }], []);
    await storedStatement(rest, CASE);
    expect(select.mock.calls[0][1]).toBe(
      `select=id,statement_check&case_id=eq.${CASE}&type=in.(mpesa_statement,bank_statement)&order=created_at.desc&limit=1`,
    );
  });

  it('counts rows past the first page: the API returns at most 1000 at a time, so the count reads every page', async () => {
    const pages = [Array.from({ length: 1000 }, (_, i) => ({ id: `a${i}` })), [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }]];
    const select = vi.fn(async (table: string, query: string) => {
      if (table === 'documents') return [{ id: DOC, statement_check: 'ok' }];
      return query.includes('offset=1000') ? pages[1] : query.includes('offset=0') ? pages[0] : [];
    });
    const rest = { select, insert: vi.fn(), rpc: vi.fn() } as unknown as Rest;
    expect(await storedStatement(rest, CASE)).toEqual({ documentId: DOC, check: 'ok', rows: 1003 });
    const rowQueries = select.mock.calls.filter((call) => call[0] === 'extracted_transactions').map((call) => call[1]);
    expect(rowQueries.every((query) => query.includes('limit=1000'))).toBe(true);
    // Paging needs a stable order, or pages can skip or repeat rows.
    expect(rowQueries.every((query) => query.includes('order=row_no.asc'))).toBe(true);
  });

  it('a case id that is not a uuid is not read at all', async () => {
    const { rest, select } = fakeRest([], []);
    expect(await storedStatement(rest, 'nope')).toBeNull();
    expect(select).not.toHaveBeenCalled();
  });
});
