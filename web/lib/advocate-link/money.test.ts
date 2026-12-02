import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LinkError } from './errors';
import { formatKesCents, parseKesCents } from './money';

describe('money typed by an advocate', () => {
  it('reads whole shillings, cents and thousands separators as integer cents', () => {
    expect(parseKesCents('600000')).toBe(60_000_000);
    expect(parseKesCents('850,000')).toBe(85_000_000);
    expect(parseKesCents('850000.5')).toBe(85_000_050);
    expect(parseKesCents('850 000.50')).toBe(85_000_050);
    expect(parseKesCents('0.01')).toBe(1);
    expect(parseKesCents('0')).toBe(0);
  });

  it('refuses anything that is not a plain amount with at most two decimals', () => {
    for (const bad of ['', '-5', '+5', '1e3', 'NaN', '1.234', '1.', '.5', '12a', '1.2.3', '1,2.3,4.5', '100000000000', '0x10']) {
      expect(() => parseKesCents(bad), JSON.stringify(bad)).toThrow(new LinkError('bad_amount'));
    }
  });

  it('round-trips: any whole cents amount reads back to itself', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 9_999_999_999_999 }), (cents) => {
      expect(parseKesCents(formatKesCents(cents))).toBe(cents);
    }), { numRuns: 500 });
  });

  it('gives only safe integers for any text of the shape it accepts', () => {
    fc.assert(fc.property(fc.stringMatching(/^[0-9]{1,11}(\.[0-9]{1,2})?$/), (text) => {
      expect(Number.isSafeInteger(parseKesCents(text))).toBe(true);
    }), { numRuns: 500 });
  });

  it('formats without a float: 85000050 is "850000.50"', () => {
    expect(formatKesCents(85_000_050)).toBe('850000.50');
    expect(formatKesCents(85_000_000)).toBe('850000');
    expect(() => formatKesCents(-1)).toThrow(new LinkError('bad_amount'));
    expect(() => formatKesCents(1.5)).toThrow(new LinkError('bad_amount'));
  });
});
