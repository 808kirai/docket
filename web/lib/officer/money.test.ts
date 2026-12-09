import { describe, expect, it, vi } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { loadMoneyTrail } from './money';

const CASE = '11111111-2222-3333-4444-555555555555';
const DOC = '66666666-7777-8888-9999-000000000000';

function fakeRest(lines: Record<string, unknown>[], movements: Record<string, unknown>[]) {
  const select = vi.fn(async (table: string, _query: string) => (table === 'ledger_lines' ? lines : movements));
  return { rest: { select, insert: vi.fn(), rpc: vi.fn() } as unknown as Rest, select };
}

describe('the money trail loader', () => {
  it('reads the claim lines and the movements of this case only, and returns the summary', async () => {
    const { rest, select } = fakeRest(
      [{ id: 'l1', case_id: CASE, transaction_id: null, description: 'Fees', amount_cents: 1000, status: 'claimed', admitted_cents: null, not_admitted_reason: null, source_ref: 'manual:officer' }],
      [{ id: 'm1', case_id: CASE, transaction_id: null, direction: 'client_to_advocate', amount_cents: 400, occurred_on: '2026-12-01', source_ref: `doc:${DOC}#row:1`, entered_by: null }],
    );
    const summary = await loadMoneyTrail(rest, CASE);
    expect(select.mock.calls[0][1]).toContain(`case_id=eq.${CASE}`);
    expect(select.mock.calls[1][1]).toContain(`case_id=eq.${CASE}`);
    expect(summary?.claim.claimedCents).toBe(1000);
    expect(summary?.trail.inCents).toBe(400);
    expect(summary?.movements).toHaveLength(1);
  });

  it('a case id that is not a uuid is not read at all', async () => {
    const { rest, select } = fakeRest([], []);
    expect(await loadMoneyTrail(rest, 'nope')).toBeNull();
    expect(select).not.toHaveBeenCalled();
  });

  it('rows that break a rule are not shown as a total: the result is null', async () => {
    const { rest } = fakeRest(
      [{ id: 'l1', case_id: CASE, transaction_id: null, description: 'Fees', amount_cents: 1000, status: 'admitted', admitted_cents: 5, not_admitted_reason: null, source_ref: 'manual:officer' }],
      [],
    );
    expect(await loadMoneyTrail(rest, CASE)).toBeNull();
  });
});
