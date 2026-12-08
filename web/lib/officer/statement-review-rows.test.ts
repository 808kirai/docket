// The review's read of the latest statement: which statement, its stored check, and every one of its rows.
import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { latestStatementReview } from './evidence';

const CASE = '11111111-2222-3333-4444-555555555555';
const DOC = '66666666-7777-8888-9999-000000000000';
const API_CAP = 1000;

/** A fake of the REST client. Like the API, it returns at most 1000 rows per request, from the offset asked for. */
function fakeRest(documents: Record<string, unknown>[], rows: Record<string, unknown>[] = []) {
  const calls: { table: string; query: string }[] = [];
  const rest: Rest = {
    async select(table, query) {
      calls.push({ table, query });
      if (table === 'documents') return documents;
      if (table === 'extracted_transactions') {
        const offset = Number(/offset=(\d+)/.exec(query)?.[1] ?? 0);
        const limit = Math.min(Number(/limit=(\d+)/.exec(query)?.[1] ?? API_CAP), API_CAP);
        return rows.slice(offset, offset + limit);
      }
      return [];
    },
    async insert() { throw new Error('the review never writes here'); },
    async rpc() { throw new Error('the review never writes here'); },
  };
  return { rest, calls };
}

const doc = (check: unknown = 'ok') => ({ id: DOC, statement_check: check });
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
  row_no: n,
  occurred_on: '2026-12-01',
  details: 'Deposit',
  paid_in_cents: 100,
  withdrawn_cents: 0,
  ...extra,
});

describe('which statement is the latest, and its check', () => {
  it('reads the latest statement of the two statement types first, one document', async () => {
    const { rest, calls } = fakeRest([doc()], [row(1)]);
    await latestStatementReview(rest, CASE);
    const query = calls.find((c) => c.table === 'documents')!.query;
    expect(query).toContain(`case_id=eq.${CASE}`);
    expect(query).toContain('type=in.(mpesa_statement,bank_statement)');
    expect(query).toContain('order=created_at.desc');
    expect(query).toContain('limit=1');
    expect(query).toContain('statement_check');
  });

  it.each(['ok', 'inconsistent', 'unchecked'])('the stored check %s is returned as it was stored', async (check) => {
    const { rest } = fakeRest([doc(check)], [row(1)]);
    expect((await latestStatementReview(rest, CASE))!.check).toBe(check);
  });

  it.each([null, undefined, 'verified', 'fake', 'OK', ''])('any other stored value (%j) is no check', async (value) => {
    // Built directly: the doc() helper's default would turn undefined into 'ok'.
    const { rest } = fakeRest([{ id: DOC, statement_check: value }], [row(1)]);
    expect((await latestStatementReview(rest, CASE))!.check).toBeNull();
  });

  it('a case with no statement gives null, and reads no rows', async () => {
    const { rest, calls } = fakeRest([]);
    expect(await latestStatementReview(rest, CASE)).toBeNull();
    expect(calls.map((c) => c.table)).toEqual(['documents']);
  });

  it('a case id that is not a uuid gives null, with no read at all', async () => {
    const { rest, calls } = fakeRest([doc()], [row(1)]);
    expect(await latestStatementReview(rest, 'not-a-case')).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('the rows of the statement', () => {
  it('every row comes back, a page at a time: 1000 and then 3 make 1003, in row order, none repeated', async () => {
    const rows = Array.from({ length: 1003 }, (_, i) => row(i + 1));
    const { rest, calls } = fakeRest([doc()], rows);
    const review = await latestStatementReview(rest, CASE);
    expect(review!.rows).toHaveLength(1003);
    expect(review!.rows.map((r) => r.row_no)).toEqual(rows.map((r) => r.row_no));
    const pages = calls.filter((c) => c.table === 'extracted_transactions').map((c) => c.query);
    expect(pages.every((q) => q.includes('order=row_no.asc'))).toBe(true);
    expect(pages.some((q) => q.includes('offset=1000'))).toBe(true);
  });

  it('each row is mapped: amounts as numbers (even when the database sends text), details null when absent', async () => {
    const { rest } = fakeRest([doc()], [
      row(1, { paid_in_cents: '4500', withdrawn_cents: 0 }),
      row(2, { paid_in_cents: null, withdrawn_cents: '2000', details: undefined }),
      row(3, { details: 'Fee' }),
    ]);
    const { rows } = (await latestStatementReview(rest, CASE))!;
    expect(rows[0]).toMatchObject({ row_no: 1, paid_in_cents: 4500, withdrawn_cents: 0, details: 'Deposit' });
    expect(rows[1]).toMatchObject({ row_no: 2, paid_in_cents: 0, withdrawn_cents: 2000, details: null });
    expect(rows[2]!.details).toBe('Fee');
    for (const r of rows) expect(typeof r.paid_in_cents).toBe('number');
  });
});
