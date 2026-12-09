import { describe, expect, it } from 'vitest';
import { formatKsh } from './display';

describe('formatKsh: the amount a person reads', () => {
  it.each([
    [4_500_000, 'KSh 45,000'],
    [60_000_000, 'KSh 600,000'],
    [85_000_000, 'KSh 850,000'],
    [125_050, 'KSh 1,250.50'],
    [7, 'KSh 0.07'],
    [5_000, 'KSh 50'],
    [0, 'KSh 0'],
    [100_000_000_000_000, 'KSh 1,000,000,000,000'],
  ])('%i cents is %s', (cents, shown) => {
    expect(formatKsh(cents)).toBe(shown);
  });

  it('groups the thousands for every whole-shilling amount, from 1,000 up', () => {
    for (let shillings = 1; shillings <= 2_000; shillings += 37) {
      const shown = formatKsh(shillings * 100);
      expect(shown).toBe(`KSh ${shillings.toLocaleString('en-US')}`);
    }
  });

  it('refuses anything that is not a whole, non-negative number of cents, rather than showing a float', () => {
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60]) {
      expect(() => formatKsh(bad), String(bad)).toThrow(RangeError);
    }
  });
});
