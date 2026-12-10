// The settlement form's checks: whole shillings only, integer cents, a real last day, at least one instalment. Also
// property tests: the total is exactly the sum of what the officer typed, in integer cents, never a float.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { planSettlement } from './settlement-plan';
import { deadlineExpiresAt } from '../rules';

const ok = (amountText: string, lastDay = '2026-12-14') => planSettlement({ terms: 'Paid in instalments.', instalments: [{ amountText, lastDay }] });

describe('planSettlement: the amounts the officer typed', () => {
  it('turns a whole-shilling amount into integer cents, with or without the KES prefix and commas', () => {
    for (const text of ['15,000', '15000', 'KES 15,000', 'KSh 15,000', '15,000/=']) {
      const plan = ok(text);
      expect(plan.ok, text).toBe(true);
      if (plan.ok) expect(plan.instalments[0]!.amountCents).toBe(1_500_000);
    }
  });

  it('refuses cents, zero, negatives, and text that is not an amount', () => {
    expect(ok('15,000.50')).toEqual({ ok: false, errors: ['not_whole_shillings'] });
    expect(ok('0').ok).toBe(false);
    expect(ok('-5,000').ok).toBe(false);
    expect(ok('fifteen thousand').ok).toBe(false);
  });

  it('refuses a row with an amount and no date, or a date and no amount', () => {
    expect(planSettlement({ terms: 'x', instalments: [{ amountText: '15,000', lastDay: '' }] })).toEqual({ ok: false, errors: ['bad_date'] });
    expect(planSettlement({ terms: 'x', instalments: [{ amountText: '', lastDay: '2026-12-14' }] })).toEqual({ ok: false, errors: ['bad_amount'] });
  });

  it('refuses a date that does not exist', () => {
    expect(ok('15,000', '2026-02-30')).toEqual({ ok: false, errors: ['bad_date'] });
    expect(ok('15,000', '14/12/2026')).toEqual({ ok: false, errors: ['bad_date'] });
  });

  it('needs at least one instalment and skips rows that are entirely empty', () => {
    expect(planSettlement({ terms: 'x', instalments: [] })).toEqual({ ok: false, errors: ['no_instalments'] });
    expect(planSettlement({ terms: 'x', instalments: [{ amountText: ' ', lastDay: '' }] })).toEqual({ ok: false, errors: ['no_instalments'] });
    const plan = planSettlement({ terms: 'x', instalments: [{ amountText: '15,000', lastDay: '2026-12-14' }, { amountText: '', lastDay: '' }] });
    expect(plan.ok && plan.instalments.length).toBe(1);
  });

  it('needs terms', () => {
    expect(planSettlement({ terms: '   ', instalments: [{ amountText: '15,000', lastDay: '2026-12-14' }] })).toEqual({ ok: false, errors: ['terms_required'] });
  });

  it('sets the due instant the way every deadline is set: 00:00 Nairobi the day after the last day', () => {
    const plan = ok('15,000', '2026-12-14');
    expect(plan.ok && plan.instalments[0]!.dueAt).toBe(deadlineExpiresAt('2026-12-14'));
    expect(plan.ok && plan.instalments[0]!.dueAt).toBe('2026-12-14T21:00:00.000Z');
  });
});

describe('planSettlement: property tests (integer money, no floats)', () => {
  const day = fc.integer({ min: 0, max: 365 * 3 }).map((n) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString().slice(0, 10));
  const row = fc.record({ shillings: fc.integer({ min: 1, max: 10_000_000 }), lastDay: day });

  it('the total is exactly the sum of the typed shillings in cents, and every figure is an integer', () => {
    fc.assert(fc.property(fc.array(row, { minLength: 1, maxLength: 12 }), (rows) => {
      const plan = planSettlement({
        terms: 'Paid in instalments.',
        instalments: rows.map((r) => ({ amountText: r.shillings.toLocaleString('en-US'), lastDay: r.lastDay })),
      });
      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      const expected = rows.reduce((sum, r) => sum + r.shillings * 100, 0);
      expect(plan.totalCents).toBe(expected);
      expect(Number.isSafeInteger(plan.totalCents)).toBe(true);
      for (const instalment of plan.instalments) {
        expect(Number.isInteger(instalment.amountCents)).toBe(true);
        expect(instalment.amountCents % 100).toBe(0);
      }
    }));
  });
});
