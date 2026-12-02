import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  MANUAL_SOURCES, assertSourceRef, formatSourceRef, isSourceRef, parseSourceRef,
} from './source';

const DOC = '7f3a9c52-1b4e-4d8a-9e60-2c5f8a1d3b70';

describe('source references', () => {
  it('formats and parses a statement row', () => {
    expect(formatSourceRef({ kind: 'doc', documentId: DOC, rowNo: 12 })).toBe(`doc:${DOC}#row:12`);
    expect(parseSourceRef(`doc:${DOC}#row:12`)).toEqual({ kind: 'doc', documentId: DOC, rowNo: 12 });
  });

  it.each(MANUAL_SOURCES)('accepts the manual source "%s"', (by) => {
    expect(formatSourceRef({ kind: 'manual', by })).toBe(`manual:${by}`);
    expect(parseSourceRef(`manual:${by}`)).toEqual({ kind: 'manual', by });
  });

  it('accepts the source the seed uses', () => {
    expect(isSourceRef('manual:complainant')).toBe(true);
  });

  it.each([
    '', 'manual', 'manual:', 'manual:Wanjiku Kamau', 'manual:Complainant', 'manual:complainant ',
    ' manual:complainant', 'manual:complainant\n', 'manual:officer;drop', 'manual:0712345678',
    'manual:someone', 'MANUAL:officer',
    `doc:${DOC}`, `doc:${DOC}#row:`, `doc:${DOC}#row:0`, `doc:${DOC}#row:012`, `doc:${DOC}#row:-1`,
    `doc:${DOC}#row:1.5`, `doc:${DOC}#row:1 `, `doc:${DOC}#row:1\n`, `doc:${DOC.toUpperCase()}#row:1`,
    `doc:${DOC.slice(1)}#row:1`, `doc:${DOC}#row:1#row:2`, `doc:7f3a#row:12`, `Doc:${DOC}#row:1`,
    `doc:${DOC}#row:٣`, `doc:${DOC}#row:99999999999999999999`, `xdoc:${DOC}#row:1`,
    `doc:${DOC}#row:1 manual:officer`,
  ])('refuses %j', (text) => {
    expect(parseSourceRef(text)).toBeNull();
    expect(isSourceRef(text)).toBe(false);
    expect(() => assertSourceRef(text)).toThrow(RangeError);
  });

  it('refuses a source that is not text', () => {
    expect(parseSourceRef(undefined as unknown as string)).toBeNull();
    expect(parseSourceRef(42 as unknown as string)).toBeNull();
  });

  it('refuses to format a bad reference', () => {
    expect(() => formatSourceRef({ kind: 'doc', documentId: 'nope', rowNo: 1 })).toThrow(RangeError);
    expect(() => formatSourceRef({ kind: 'doc', documentId: DOC, rowNo: 0 })).toThrow(RangeError);
    expect(() => formatSourceRef({ kind: 'doc', documentId: DOC, rowNo: 1.5 })).toThrow(RangeError);
    expect(() => formatSourceRef({ kind: 'doc', documentId: DOC, rowNo: Number.MAX_SAFE_INTEGER + 1 })).toThrow(RangeError);
    expect(() => formatSourceRef({ kind: 'manual', by: 'Wanjiku' as 'officer' })).toThrow(RangeError);
  });

  it('the error does not repeat what it was given', () => {
    const secret = 'manual:Wanjiku Kamau 0712345678';
    try {
      assertSourceRef(secret);
    } catch (e) {
      expect(String((e as Error).message)).not.toContain('Wanjiku');
      expect(String((e as Error).message)).not.toContain('0712');
    }
  });
});

describe('source references: properties', () => {
  const uuid = fc.uuid().map((u) => u.toLowerCase());

  it('a statement row round-trips', () => {
    fc.assert(
      fc.property(uuid, fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }), (documentId, rowNo) => {
        const text = formatSourceRef({ kind: 'doc', documentId, rowNo });
        expect(parseSourceRef(text)).toEqual({ kind: 'doc', documentId, rowNo });
        expect(formatSourceRef(parseSourceRef(text)!)).toBe(text);
      }),
      { numRuns: 300 },
    );
  });

  it('a text that parses is exactly what format gives back: there is one way to write each reference', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (text) => {
        const parsed = parseSourceRef(text);
        if (parsed) expect(formatSourceRef(parsed)).toBe(text);
      }),
      { numRuns: 500 },
    );
  });

  it('anything with free text after manual: is refused', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 40 }), (word) => {
        fc.pre(!(MANUAL_SOURCES as readonly string[]).includes(word));
        expect(parseSourceRef(`manual:${word}`)).toBeNull();
      }),
      { numRuns: 300 },
    );
  });

  it('a valid reference with one character changed, added or removed is not another valid one', () => {
    fc.assert(
      fc.property(uuid, fc.integer({ min: 1, max: 999_999 }), fc.integer({ min: 0, max: 60 }), (documentId, rowNo, at) => {
        const text = formatSourceRef({ kind: 'doc', documentId, rowNo });
        const i = at % text.length;
        const damaged = [text.slice(0, i) + text.slice(i + 1), text.slice(0, i) + '!' + text.slice(i)];
        for (const d of damaged) {
          const parsed = parseSourceRef(d);
          if (parsed) expect(formatSourceRef(parsed)).toBe(d); // never a silent repair
        }
      }),
      { numRuns: 300 },
    );
  });
});
