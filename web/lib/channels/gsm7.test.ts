import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { gsm7Length, isGsm7, SINGLE_SEGMENT } from './gsm7';

describe('GSM-7 for one SMS segment', () => {
  it('accepts plain ASCII letters, digits, punctuation and line breaks', () => {
    expect(isGsm7('ACC: case ACC/2026/000001 is now: Received. Check online (or USSD) for details!\nThanks')).toBe(true);
  });
  it('refuses curly quotes, curly apostrophes, dashes and the backtick, which are not GSM-7', () => {
    for (const ch of ['\u2019', '\u2018', '\u201C', '\u201D', '\u2013', '\u2014', '`']) {
      expect(isGsm7(`kesi ${ch} ya`), JSON.stringify(ch)).toBe(false);
    }
  });
  it('counts the extension characters (^ { } \\ [ ] ~ |) as two each', () => {
    expect(gsm7Length('abc')).toBe(3);
    expect(gsm7Length('a^b')).toBe(4);
    expect(gsm7Length('[]')).toBe(4);
  });
  it('the segment limit is 160 characters', () => {
    expect(SINGLE_SEGMENT).toBe(160);
  });
  it('property: any ASCII text without the backtick is GSM-7, and its length never goes down', () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 0x20, max: 0x7e }).filter((c) => c !== 0x60)).map((a) => String.fromCharCode(...a)), (clean) => {
      expect(isGsm7(clean)).toBe(true);
      expect(gsm7Length(clean)).toBeGreaterThanOrEqual(clean.length);
    }));
  });
});
