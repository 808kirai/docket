// The working-days field on the route form (R03). The limit is an app setting, not a legal rule.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { DEFAULT_ADVOCATE_RESPONSE_DAYS } from '../rules/constants';
import { isWorkingDays, parseWorkingDays } from './working-days';

const MAX = APP_SETTINGS.maxAnswerWorkingDays;

describe('parseWorkingDays', () => {
  it('reads a whole number from 1 to the limit, with spaces around it', () => {
    expect(parseWorkingDays('10')).toBe(10);
    expect(parseWorkingDays(' 1 ')).toBe(1);
    expect(parseWorkingDays(String(MAX))).toBe(MAX);
    expect(parseWorkingDays('007')).toBe(7);
  });

  it('refuses anything else', () => {
    for (const bad of ['', ' ', '0', '00', String(MAX + 1), '-3', '+3', '10.5', '10,0', '1e1', '0x10', 'ten', 'kumi', '1 0', '9007199254740993', 'NaN', 'Infinity', '١٠']) {
      expect(parseWorkingDays(bad), bad).toBeNull();
    }
  });

  it('the default period is a value the field accepts', () => {
    expect(parseWorkingDays(String(DEFAULT_ADVOCATE_RESPONSE_DAYS.days))).toBe(DEFAULT_ADVOCATE_RESPONSE_DAYS.days);
  });

  it('the limit is 60 working days (an app setting)', () => {
    expect(MAX).toBe(60);
  });

  it('P: every whole number from 1 to the limit round-trips, with any spaces around it', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: MAX }), fc.constantFrom('', ' ', '  ', '\t'), (n, pad) => {
      expect(parseWorkingDays(`${pad}${n}${pad}`)).toBe(n);
      expect(isWorkingDays(n)).toBe(true);
    }));
  });

  it('P: any whole number outside 1 to the limit is refused', () => {
    const outside = fc.oneof(fc.integer({ min: -1_000_000, max: 0 }), fc.integer({ min: MAX + 1, max: 1_000_000_000 }));
    fc.assert(fc.property(outside, (n) => {
      expect(parseWorkingDays(String(n))).toBeNull();
      expect(isWorkingDays(n)).toBe(false);
    }));
  });

  it('P: the result is null or a whole number from 1 to the limit, whatever is typed', () => {
    fc.assert(fc.property(fc.string(), (text) => {
      const days = parseWorkingDays(text);
      if (days !== null) {
        expect(Number.isSafeInteger(days)).toBe(true);
        expect(days >= 1 && days <= MAX).toBe(true);
        expect(String(days)).toBe(text.trim().replace(/^0+(?=\d)/, ''));
      }
    }));
  });

  it('P: a number that is not whole is refused', () => {
    fc.assert(fc.property(fc.double({ min: 1, max: MAX, noNaN: true }).filter((n) => !Number.isInteger(n)), (n) => {
      expect(parseWorkingDays(String(n))).toBeNull();
      expect(isWorkingDays(n)).toBe(false);
    }));
  });
});
