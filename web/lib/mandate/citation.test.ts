import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { collapse, MIN_QUOTE_LENGTH, quoteIsVerbatim } from './citation';

const CHUNK = 'The Commission may summon any witness, require documents and examine the advocate\non oath before it makes an order.';

describe('a quoted citation', () => {
  it('passes when the words are in the chunk', () => {
    expect(quoteIsVerbatim('summon any witness, require documents', CHUNK)).toBe(true);
  });

  it('passes with different whitespace, and only whitespace', () => {
    expect(quoteIsVerbatim('examine   the advocate on\toath', CHUNK)).toBe(true);
    expect(quoteIsVerbatim('  examine the advocate\non oath  ', CHUNK)).toBe(true);
  });

  it('fails on any change to a word, case or punctuation', () => {
    expect(quoteIsVerbatim('summon any witnesses, require documents', CHUNK)).toBe(false);
    expect(quoteIsVerbatim('Summon any witness, require documents', CHUNK)).toBe(false);
    expect(quoteIsVerbatim('summon any witness; require documents', CHUNK)).toBe(false);
  });

  it('fails for an invented quote, and for a quote shorter than the minimum', () => {
    expect(quoteIsVerbatim('the Commission may hang the advocate in the square', CHUNK)).toBe(false);
    expect(quoteIsVerbatim('witness', CHUNK)).toBe(false);
    expect(quoteIsVerbatim('x'.repeat(MIN_QUOTE_LENGTH - 1), 'x'.repeat(MIN_QUOTE_LENGTH - 1))).toBe(false);
  });

  it('collapses whitespace and trims, and nothing else', () => {
    expect(collapse('  a \t b\n\nc ')).toBe('a b c');
    expect(collapse('A.B')).toBe('A.B');
  });

  it('property: every substring of the chunk that is long enough passes', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: CHUNK.length - 1 }), fc.integer({ min: MIN_QUOTE_LENGTH, max: 60 }), (start, len) => {
      const quote = CHUNK.slice(start, start + len);
      fc.pre(collapse(quote).length >= MIN_QUOTE_LENGTH);
      expect(quoteIsVerbatim(quote, CHUNK)).toBe(true);
    }), { numRuns: 300 });
  });

  it('property: a substring with one letter swapped for another fails', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: CHUNK.length - 30 }), fc.integer({ min: 0, max: 19 }), (start, at) => {
      const quote = CHUNK.slice(start, start + 30).split('');
      const original = quote[at]!;
      quote[at] = original === 'Z' ? 'Q' : 'Z';
      const changed = quote.join('');
      fc.pre(!CHUNK.includes(changed));
      expect(quoteIsVerbatim(changed, CHUNK)).toBe(false);
    }), { numRuns: 300 });
  });
});

describe('typographic quotes and dashes', () => {
  const CURLY = 'The advocate’s client said “no” – not now — and left.';
  const STRAIGHT = "The advocate's client said \"no\" - not now - and left.";

  it('a curly quote in the quote matches a straight one in the chunk, and the reverse', () => {
    expect(quoteIsVerbatim("The advocate's client said \"no\" - not now", CURLY)).toBe(true);
    expect(quoteIsVerbatim('The advocate’s client said “no” – not now', STRAIGHT)).toBe(true);
  });

  it('a changed letter still fails, even with the quotes folded', () => {
    expect(quoteIsVerbatim('The advocate’s client said “yes” – not now', CURLY)).toBe(false);
    expect(quoteIsVerbatim("The advocates' client said \"no\" - not now", STRAIGHT)).toBe(false);
  });

  it('case and punctuation other than quotes and dashes still have to match', () => {
    expect(quoteIsVerbatim('the advocate’s client said “no” – not now', CURLY)).toBe(false);
    expect(quoteIsVerbatim('The advocate’s client said “no”; not now', CURLY)).toBe(false);
  });
});
