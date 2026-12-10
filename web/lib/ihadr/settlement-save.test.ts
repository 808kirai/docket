// The save and the move: order of writes, the already-saved retry, and what a refused move leaves behind. The Rest
// client is a fake that records each call; the database rules are tested in db/tests/settlement-setup.test.ts.
import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { planSettlement } from './settlement-plan';
import { saveSettlementAndMove } from './settlement-save';

const CASE_ID = '22222222-2222-4222-8222-222222222222';
const SETTLEMENT_ID = '33333333-3333-4333-8333-333333333333';
const plan = (() => {
  const p = planSettlement({ terms: 'Paid in instalments.', instalments: [{ amountText: '15,000', lastDay: '2026-12-14' }, { amountText: '15,000', lastDay: '2027-01-14' }] });
  if (!p.ok) throw new Error('bad fixture');
  return p;
})();

function fakeRest(opts: { existing?: Record<string, unknown>[]; instalmentsExisting?: Record<string, unknown>[]; moveStatus?: unknown; moveThrows?: boolean; insertFails?: boolean; instalmentsFail?: boolean } = {}) {
  const calls: { op: string; args: unknown }[] = [];
  const rest: Rest = {
    async select(table) {
      calls.push({ op: `select:${table}`, args: null });
      if (table === 'settlements') return opts.existing ?? [];
      if (table === 'instalments') return opts.instalmentsExisting ?? [];
      return [];
    },
    async insert(table, row) {
      calls.push({ op: `insert:${table}`, args: row });
      if (opts.insertFails) throw new Error('refused');
    },
    async insertReturning(table, row) {
      calls.push({ op: `insertReturning:${table}`, args: row });
      if (opts.insertFails) throw new Error('refused');
      return { id: SETTLEMENT_ID };
    },
    async insertMany(table, rows) {
      calls.push({ op: `insertMany:${table}`, args: rows });
      if (opts.insertFails || opts.instalmentsFail) throw new Error('refused');
    },
    async rpc(name, body) {
      calls.push({ op: `rpc:${name}`, args: body });
      if (opts.moveThrows) throw new Error('refused by the database');
      return opts.moveStatus ?? 'settlement_tracking';
    },
  };
  return { rest, calls };
}

const NOW = '2026-12-10T10:00:00.000Z';

describe('saveSettlementAndMove', () => {
  it('writes the settlement, then its instalments, then moves the case to settlement_tracking', async () => {
    const { rest, calls } = fakeRest();
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: true });
    expect(calls.map((c) => c.op)).toEqual([
      'select:settlements', 'insertReturning:settlements', 'insertMany:instalments', 'rpc:transition_case',
    ]);
    expect(calls[1]!.args).toEqual({ case_id: CASE_ID, terms: 'Paid in instalments.', total_cents: 3_000_000, agreed_at: NOW });
    expect(calls[2]!.args).toEqual([
      { settlement_id: SETTLEMENT_ID, due_at: plan.instalments[0]!.dueAt, amount_cents: 1_500_000 },
      { settlement_id: SETTLEMENT_ID, due_at: plan.instalments[1]!.dueAt, amount_cents: 1_500_000 },
    ]);
    expect(calls[3]!.args).toEqual({ p_case_id: CASE_ID, p_to: 'settlement_tracking', p_reason: null, p_route: null, p_rules_version: null });
  });

  it('a settlement already saved for this same agreement is not written again; only the move is retried', async () => {
    const { rest, calls } = fakeRest({ existing: [{ id: SETTLEMENT_ID, terms: 'Paid in instalments.', total_cents: 3_000_000 }], instalmentsExisting: [{ id: 'x' }] });
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: true });
    expect(calls.map((c) => c.op)).toEqual(['select:settlements', 'select:instalments', 'rpc:transition_case']);
  });

  it('a settlement saved without its instalments gets them once, then the case moves (no second settlement)', async () => {
    const { rest, calls } = fakeRest({ existing: [{ id: SETTLEMENT_ID, terms: 'Paid in instalments.', total_cents: 3_000_000 }], instalmentsExisting: [] });
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: true });
    expect(calls.map((c) => c.op)).toEqual(['select:settlements', 'select:instalments', 'insertMany:instalments', 'rpc:transition_case']);
    expect(calls.filter((c) => c.op === 'insertReturning:settlements')).toEqual([]);
    expect((calls[2]!.args as { settlement_id: string }[]).every((row) => row.settlement_id === SETTLEMENT_ID)).toBe(true);
  });

  it('an orphan settlement whose instalments are refused again leaves the case in ihadr, with a code', async () => {
    const { rest, calls } = fakeRest({ existing: [{ id: SETTLEMENT_ID, terms: 'Paid in instalments.', total_cents: 3_000_000 }], instalmentsExisting: [], insertFails: true });
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: false, code: 'save_failed' });
    expect(calls.some((c) => c.op === 'rpc:transition_case')).toBe(false);
  });

  it('a settlement with instalments but different terms or total is refused, and nothing is written or moved', async () => {
    for (const existing of [
      { id: SETTLEMENT_ID, terms: 'Paid in instalments.', total_cents: 4_500_000 },
      { id: SETTLEMENT_ID, terms: 'Different terms.', total_cents: 3_000_000 },
    ]) {
      const { rest, calls } = fakeRest({ existing: [existing], instalmentsExisting: [{ id: 'x' }] });
      expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: false, code: 'settlement_exists' });
      expect(calls.map((c) => c.op)).toEqual(['select:settlements', 'select:instalments']);
    }
  });

  it('the first save: the settlement row is written, its instalments are refused, so the result is save_failed and the case does not move', async () => {
    const { rest, calls } = fakeRest({ instalmentsFail: true });
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: false, code: 'save_failed' });
    expect(calls.map((c) => c.op)).toEqual(['select:settlements', 'insertReturning:settlements', 'insertMany:instalments']);
    expect(calls.some((c) => c.op === 'rpc:transition_case')).toBe(false);
  });

  it('when the instalments are refused, the case does not move', async () => {
    const { rest, calls } = fakeRest({ insertFails: true });
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: false, code: 'save_failed' });
    expect(calls.some((c) => c.op === 'rpc:transition_case')).toBe(false);
  });

  it('when the database refuses the move, the code is move_failed and the saved settlement stays', async () => {
    const { rest } = fakeRest({ moveThrows: true });
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: false, code: 'move_failed' });
  });

  it('a move that answers with another status is not a success', async () => {
    const { rest } = fakeRest({ moveStatus: 'ihadr' });
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan, now: NOW })).toEqual({ ok: false, code: 'move_failed' });
  });

  it('refuses a case id that is not a UUID before any write', async () => {
    const { rest, calls } = fakeRest();
    await expect(saveSettlementAndMove(rest, { caseId: "1'; drop", plan, now: NOW })).rejects.toThrow('not a case id');
    expect(calls).toEqual([]);
  });
});
