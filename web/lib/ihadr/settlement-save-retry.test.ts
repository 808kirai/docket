// A settlement save that is retried: the stored terms and total never get out of step with the stored instalments, and
// the case moves only when they agree. The database is a small in-memory fake with faults: the settlement row can be
// refused, the instalments (one request, so all or none) can be refused, and the move can be refused. Money is
// integer cents.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Rest } from '../advocate-link/rest';
import { planSettlement } from './settlement-plan';
import { saveSettlementAndMove } from './settlement-save';

const CASE_ID = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-10T10:00:00.000Z';

function formOf(terms: string, amounts: string[]) {
  const dates = ['2026-12-14', '2027-01-14', '2027-02-14'];
  const plan = planSettlement({ terms, instalments: amounts.map((amountText, i) => ({ amountText, lastDay: dates[i]! })) });
  if (!plan.ok) throw new Error('bad fixture');
  return plan;
}

// Three forms that differ from each other in the terms, the total, or both.
const FORMS = [
  formOf('First terms.', ['15,000', '15,000']), // 3,000,000 cents
  formOf('Second terms.', ['20,000', '10,000']), // same total, other terms
  formOf('First terms.', ['10,000', '5,000']), // same terms, other total
];

type Fault = 'none' | 'settlement_insert' | 'instalments_insert' | 'move';

interface Db {
  settlements: { id: string; terms: string; total_cents: number }[];
  instalments: { settlement_id: string; amount_cents: number }[];
  moved: boolean;
}

function fakeDb() {
  const db: Db = { settlements: [], instalments: [], moved: false };
  let fault: Fault = 'none';
  const rest: Rest = {
    async select(table) {
      if (table === 'settlements') return db.settlements.slice(-1).map((s) => ({ ...s }));
      if (table === 'instalments') return db.instalments.slice(0, 1).map((i) => ({ id: 'x', ...i }));
      return [];
    },
    async insert() {
      throw new Error('instalments must not be written row by row');
    },
    async insertReturning(_table, row) {
      if (fault === 'settlement_insert') throw new Error('refused');
      const id = `settlement-${db.settlements.length + 1}`;
      db.settlements.push({ id, terms: String(row.terms), total_cents: Number(row.total_cents) });
      return { id };
    },
    async insertMany(_table, rows) {
      // One request: all rows or none.
      if (fault === 'instalments_insert') throw new Error('refused');
      for (const row of rows) db.instalments.push({ settlement_id: String(row.settlement_id), amount_cents: Number(row.amount_cents) });
    },
    async rpc() {
      if (fault === 'move') return 'ihadr';
      db.moved = true;
      return 'settlement_tracking';
    },
  };
  return {
    db,
    async attempt(form: (typeof FORMS)[number], next: Fault) {
      fault = next;
      return saveSettlementAndMove(rest, { caseId: CASE_ID, plan: form, now: NOW });
    },
  };
}

const sumOf = (db: Db, settlementId: string) =>
  db.instalments.filter((i) => i.settlement_id === settlementId).reduce((total, i) => total + i.amount_cents, 0);

describe('a retried settlement save', () => {
  it('an orphan settlement is not completed with another form\'s instalments: refused, nothing written, no move', async () => {
    for (const other of [FORMS[1]!, FORMS[2]!]) {
      const { db, attempt } = fakeDb();
      expect(await attempt(FORMS[0]!, 'instalments_insert')).toEqual({ ok: false, code: 'save_failed' });
      expect(db.settlements).toHaveLength(1);
      expect(await attempt(other, 'none')).toEqual({ ok: false, code: 'settlement_exists' });
      expect(db.instalments).toHaveLength(0);
      expect(db.moved).toBe(false);
    }
  });

  it('an orphan settlement is completed by the same form, and then the stored total is the sum of the instalments', async () => {
    const { db, attempt } = fakeDb();
    expect(await attempt(FORMS[0]!, 'instalments_insert')).toEqual({ ok: false, code: 'save_failed' });
    expect(await attempt(FORMS[0]!, 'none')).toEqual({ ok: true });
    expect(db.settlements).toHaveLength(1);
    expect(db.moved).toBe(true);
    expect(sumOf(db, db.settlements[0]!.id)).toBe(db.settlements[0]!.total_cents);
    expect(db.settlements[0]!.total_cents).toBe(FORMS[0]!.totalCents);
  });

  it('a refused move leaves the saved settlement; the same form retries only the move, another form is refused', async () => {
    const { db, attempt } = fakeDb();
    expect(await attempt(FORMS[0]!, 'move')).toEqual({ ok: false, code: 'move_failed' });
    expect(await attempt(FORMS[1]!, 'none')).toEqual({ ok: false, code: 'settlement_exists' });
    expect(db.moved).toBe(false);
    expect(await attempt(FORMS[0]!, 'none')).toEqual({ ok: true });
    expect(db.settlements).toHaveLength(1);
    expect(db.instalments).toHaveLength(FORMS[0]!.instalments.length);
  });

  it('the instalments are never written row by row, so a failure cannot leave some of them', async () => {
    const calls: string[] = [];
    const rest: Rest = {
      async select() { return []; },
      async insert(table) { calls.push(`insert:${table}`); },
      async insertReturning() { return { id: 'settlement-1' }; },
      async rpc() { calls.push('rpc'); return 'settlement_tracking'; },
    };
    expect(await saveSettlementAndMove(rest, { caseId: CASE_ID, plan: FORMS[0]!, now: NOW })).toEqual({ ok: false, code: 'save_failed' });
    expect(calls).toEqual([]);
  });
});

describe('any run of failed saves and retries (property)', () => {
  const attempt = fc.record({
    form: fc.integer({ min: 0, max: FORMS.length - 1 }),
    fault: fc.constantFrom<Fault>('none', 'settlement_insert', 'instalments_insert', 'move'),
  });

  it('never stores a total that is not the sum of the instalments, and moves only with the form\'s own terms and total', async () => {
    await fc.assert(fc.asyncProperty(fc.array(attempt, { minLength: 1, maxLength: 10 }), async (steps) => {
      const { db, attempt: run } = fakeDb();
      for (const step of steps) {
        const form = FORMS[step.form]!;
        const outcome = await run(form, step.fault);
        // At most one settlement, and its instalments (when it has any) add up to its total, in integer cents.
        expect(db.settlements.length).toBeLessThanOrEqual(1);
        for (const settlement of db.settlements) {
          expect(Number.isInteger(settlement.total_cents)).toBe(true);
          const count = db.instalments.filter((i) => i.settlement_id === settlement.id).length;
          if (count > 0) expect(sumOf(db, settlement.id)).toBe(settlement.total_cents);
        }
        if (db.moved) {
          // The case moved: the stored settlement is this form's, with all its instalments.
          expect(outcome).toEqual({ ok: true });
          const settlement = db.settlements[0]!;
          expect(settlement.terms).toBe(form.terms);
          expect(settlement.total_cents).toBe(form.totalCents);
          expect(sumOf(db, settlement.id)).toBe(settlement.total_cents);
          break;
        }
      }
    }), { numRuns: 300 });
  });
});
