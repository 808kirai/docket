import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { safeNextPath } from './next-path';

const FALLBACK = '/staff';
const BACKSLASH = String.fromCharCode(92);
const NUL = String.fromCharCode(0);

describe('the path after sign-in', () => {
  it('keeps a staff path on this site', () => {
    expect(safeNextPath('/staff', FALLBACK)).toBe('/staff');
    expect(safeNextPath('/staff/cases?x=1', FALLBACK)).toBe('/staff/cases?x=1');
    expect(safeNextPath('/sw/staff', FALLBACK)).toBe('/sw/staff');
  });

  it('refuses anything that could leave the site', () => {
    const bad = [
      'https://evil.example/staff', '//evil.example/staff', `/${BACKSLASH}evil.example`, '/%2F%2Fevil.example',
      '/staff/%2e%2e/%2e%2e/', 'javascript:alert(1)', 'staff', '/', '/advocate', '/respond/x',
      `/staff${BACKSLASH}..${BACKSLASH}x`, `/staff${NUL}`, '/%5Cevil', '/staff:x', '/staffing', null, undefined, '',
    ];
    for (const value of bad) {
      expect(safeNextPath(value as string | null, FALLBACK), JSON.stringify(value)).toBe(FALLBACK);
    }
  });

  it('property: the result is always the fallback or a same-site staff path', () => {
    fc.assert(fc.property(fc.string({ maxLength: 80 }), (value) => {
      const out = safeNextPath(value, FALLBACK);
      expect(out.startsWith('/')).toBe(true);
      expect(out.startsWith('//')).toBe(false);
      expect(out.includes(BACKSLASH)).toBe(false);
      expect(out.includes(':')).toBe(false);
      expect(out === FALLBACK || out.startsWith('/staff') || out.startsWith('/sw/staff')).toBe(true);
    }), { numRuns: 1000 });
  });
});
