// The money trail reads every row of the case. The API returns at most 1000 rows per request, so a plain read would
// silently leave rows out of the total. These tests pin the paging and the order that keeps it exact.
import { describe, expect, it, vi } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { loadMoneyTrail } from './money';

const CASE = '11111111-2222-3333-4444-555555555555';
const API_CAP = 1000;

/** A fake of the REST client: returns at most 1000 rows per request, from the offset asked for, like the API. */
function pagedRest(rowsByTable: Record<string, Record<string, unknown>[]>) {
  const calls: { table: string; query: string }[] = [];
  const select = vi.fn(async (table: string, query: string) => {
    calls.push({ table, query });
    const rows = rowsByTable[table] ?? [];
    const offset = Number(/offset=(\d+)/.exec(query)?.[1] ?? 0);
    const limit = Math.min(Number(/limit=(\d+)/.exec(query)?.[1] ?? API_CAP), API_CAP);
    return rows.slice(offset, offset + limit);
  });
  return { rest: { select, insert: vi.fn(), rpc: vi.fn() } as unknown as Rest, calls };
}

const movement = (i: number) => ({
  id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
  case_id: CASE,
  transaction_id: null,
  direction: 'client_to_advocate',
  amount_cents: 100,
  occurred_on: '2026-12-01',
  source_ref: 'manual:officer',
  entered_by: null,
});

const line = (i: number) => ({
  id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
  case_id: CASE,
  transaction_id: null,
  description: `Fee ${i}`,
  amount_cents: 100,
  status: 'claimed',
  admitted_cents: null,
  not_admitted_reason: null,
  source_ref: 'manual:officer',
});

describe('the money trail reads every movement, a page at a time', () => {
  it('1000 rows on the first page and 3 on the second make 1003 movements in the summary', async () => {
    const rows = Array.from({ length: 1003 }, (_, i) => movement(i + 1));
    const { rest, calls } = pagedRest({ money_movements: rows });
    const summary = await loadMoneyTrail(rest, CASE);
    expect(summary).not.toBeNull();
    expect(summary!.movements).toHaveLength(1003);
    expect(summary!.trail.inCents).toBe(1003 * 100);
    const pages = calls.filter((c) => c.table === 'money_movements').map((c) => c.query);
    expect(pages.some((q) => q.includes('offset=1000'))).toBe(true);
  });

  it('every page of the movements carries the stable order: occurred_on, then id', async () => {
    const { rest, calls } = pagedRest({ money_movements: Array.from({ length: 1003 }, (_, i) => movement(i + 1)) });
    await loadMoneyTrail(rest, CASE);
    const pages = calls.filter((c) => c.table === 'money_movements').map((c) => c.query);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    for (const q of pages) expect(q).toContain('order=occurred_on.asc,id.asc');
  });

  it('1000 rows and 3 more claim lines make 1003 lines in the summary, and every page carries the order', async () => {
    const rows = Array.from({ length: 1003 }, (_, i) => line(i + 1));
    const { rest, calls } = pagedRest({ ledger_lines: rows });
    const summary = await loadMoneyTrail(rest, CASE);
    expect(summary!.lines).toHaveLength(1003);
    expect(summary!.claim.claimedCents).toBe(1003 * 100);
    const pages = calls.filter((c) => c.table === 'ledger_lines').map((c) => c.query);
    expect(pages.some((q) => q.includes('offset=1000'))).toBe(true);
    for (const q of pages) expect(q).toContain('order=created_at.asc,id.asc');
  });
});
