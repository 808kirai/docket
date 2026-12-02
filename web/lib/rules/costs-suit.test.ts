import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { costsSuitFlag } from './index';

describe('R23: advocate has sued for unpaid costs', () => {
  it('a yes is flagged for the officer and keeps the start date', () => {
    expect(costsSuitFlag({ advocateSuedForCosts: 'yes', proceedingsStartedOn: '2026-03-04' })).toEqual({
      flags: ['R23_COSTS_SUIT'], startedOn: '2026-03-04',
    });
  });

  it('a yes with no date is still flagged, with no date recorded', () => {
    expect(costsSuitFlag({ advocateSuedForCosts: 'yes' })).toEqual({ flags: ['R23_COSTS_SUIT'], startedOn: null });
  });

  it('"I do not know" is unknown, with no flag', () => {
    expect(costsSuitFlag({ advocateSuedForCosts: 'unknown', proceedingsStartedOn: '2026-03-04' })).toEqual({ flags: [], startedOn: null });
  });

  it('no is not flagged, and the date is not kept', () => {
    expect(costsSuitFlag({ advocateSuedForCosts: 'no', proceedingsStartedOn: '2026-03-04' })).toEqual({ flags: [], startedOn: null });
  });

  it('refuses an answer that is not yes, no or unknown, and a date that is not YYYY-MM-DD', () => {
    expect(() => costsSuitFlag({ advocateSuedForCosts: 'maybe' as 'yes' })).toThrow(RangeError);
    expect(() => costsSuitFlag({ advocateSuedForCosts: 'yes', proceedingsStartedOn: '04/03/2026' })).toThrow(RangeError);
  });

  it('never rejects the complaint: the only code it can return is the flag', () => {
    fc.assert(
      fc.property(fc.constantFrom('yes', 'no', 'unknown' as const), fc.option(fc.date({ min: new Date('1970-01-01'), max: new Date('2099-12-31'), noInvalidDate: true }).map((d) => d.toISOString().slice(0, 10)), { nil: null }), (answer, date) => {
        const r = costsSuitFlag({ advocateSuedForCosts: answer, proceedingsStartedOn: date });
        expect(r.flags.every((f) => f === 'R23_COSTS_SUIT')).toBe(true);
        expect(r.flags.length === 1).toBe(answer === 'yes');
        expect(answer === 'yes' ? r.startedOn === date : r.startedOn === null).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
