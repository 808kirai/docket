import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { chunkText } from './corpus';
import { retrieve, tokens } from './retrieve';
import { FIXTURE_SOURCES } from './fixture-corpus';

const CHUNKS = FIXTURE_SOURCES.flatMap((s) => chunkText(s));

describe('keyword retrieval', () => {
  it('ranks the chunk that shares the query words first', () => {
    const [top] = retrieve('money held for a long time', CHUNKS, 3);
    expect(top!.id).toBe('fixture-code#1');
  });

  it('returns the same answer every time, and at most k chunks', () => {
    const a = retrieve('complaint substance answer court', CHUNKS, 2);
    expect(a).toHaveLength(2);
    expect(retrieve('complaint substance answer court', CHUNKS, 2)).toEqual(a);
  });

  it('returns nothing for a query with no words it can use, or an empty corpus', () => {
    expect(retrieve('the and of', CHUNKS, 5)).toEqual([]);
    expect(retrieve('money', [], 5)).toEqual([]);
  });

  it('refuses a k that is not a whole number of at least one', () => {
    expect(() => retrieve('money', CHUNKS, 0)).toThrow(RangeError);
    expect(() => retrieve('money', CHUNKS, 1.5)).toThrow(RangeError);
  });

  it('property: never more than k, and only chunks from the corpus', () => {
    fc.assert(fc.property(fc.string({ maxLength: 60 }), fc.integer({ min: 1, max: 6 }), (query, k) => {
      const got = retrieve(query, CHUNKS, k);
      expect(got.length).toBeLessThanOrEqual(k);
      for (const chunk of got) expect(CHUNKS).toContain(chunk);
    }), { numRuns: 300 });
  });

  it('tokens drop stop words and single letters', () => {
    expect(tokens('The advocate holds a KSh 600,000 for it')).toEqual(['advocate', 'holds', 'ksh', '600', '000']);
  });
});
