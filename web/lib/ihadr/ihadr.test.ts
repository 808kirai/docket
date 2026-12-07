import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isMissed, missedAt } from './instalments';
import { suggestIhadr } from './suggest';

const base = { allegesDishonesty: false, admittedCents: 4_500_000, priorComplaints: 0 };

describe('suggestIhadr (R04: an app heuristic; the Commission decides)', () => {
  it('suggests IHADR when there is no dishonesty, something was admitted, and no prior complaint', () => {
    expect(suggestIhadr(base)).toEqual({ suggest: true, notSuggestedBecause: [] });
  });

  it('gives each reason it does not suggest, as a code', () => {
    expect(suggestIhadr({ ...base, allegesDishonesty: true }).notSuggestedBecause).toEqual(['dishonesty']);
    expect(suggestIhadr({ ...base, admittedCents: 0 }).notSuggestedBecause).toEqual(['nothing_admitted']);
    expect(suggestIhadr({ ...base, priorComplaints: 2 }).notSuggestedBecause).toEqual(['prior_complaints']);
    expect(suggestIhadr({ allegesDishonesty: true, admittedCents: 0, priorComplaints: 1 }).notSuggestedBecause)
      .toEqual(['dishonesty', 'nothing_admitted', 'prior_complaints']);
  });

  it('refuses money that is not whole cents, or a count that is not a whole number', () => {
    expect(() => suggestIhadr({ ...base, admittedCents: 10.5 })).toThrow(RangeError);
    expect(() => suggestIhadr({ ...base, admittedCents: -1 })).toThrow(RangeError);
    expect(() => suggestIhadr({ ...base, priorComplaints: -1 })).toThrow(RangeError);
  });

  it('P: suggests exactly when no reason applies', () => {
    fc.assert(fc.property(fc.boolean(), fc.integer({ min: 0, max: 10_000_000_000 }), fc.integer({ min: 0, max: 5 }),
      (allegesDishonesty, admittedCents, priorComplaints) => {
        const result = suggestIhadr({ allegesDishonesty, admittedCents, priorComplaints });
        expect(result.suggest).toBe(!allegesDishonesty && admittedCents > 0 && priorComplaints === 0);
        expect(result.suggest).toBe(result.notSuggestedBecause.length === 0);
      }), { numRuns: 300 });
  });
});

describe('missedAt and isMissed (an instalment is missed after its due instant plus the grace days)', () => {
  const due = '2026-12-16T21:00:00.000Z'; // the expiry instant of a day ending 15 Dec, Nairobi

  it('is missed at the due instant with no grace, and not a moment before', () => {
    expect(missedAt(due, 0)).toBe(due);
    expect(isMissed({ dueAt: due, paidAt: null }, '2026-12-16T20:59:59.999Z', 0)).toBe(false);
    expect(isMissed({ dueAt: due, paidAt: null }, due, 0)).toBe(true);
  });

  it('adds the grace days', () => {
    expect(missedAt(due, 3)).toBe('2026-12-19T21:00:00.000Z');
    expect(isMissed({ dueAt: due, paidAt: null }, '2026-12-19T20:00:00.000Z', 3)).toBe(false);
  });

  it('is never missed once paid, however late the payment', () => {
    expect(isMissed({ dueAt: due, paidAt: '2026-12-01T00:00:00.000Z' }, '2027-01-01T00:00:00.000Z', 0)).toBe(false);
  });

  it('refuses a negative or fractional grace', () => {
    expect(() => missedAt(due, -1)).toThrow(RangeError);
    expect(() => missedAt(due, 1.5)).toThrow(RangeError);
  });

  it('P: the missed instant moves later with every grace day, one day at a time', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 365 }), (days) => {
      const a = Date.parse(missedAt(due, days));
      const b = Date.parse(missedAt(due, days + 1));
      expect(b - a).toBe(86_400_000);
    }), { numRuns: 100 });
  });
});
