import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { LinkError } from './errors';
import { hashToken, isWellFormedToken, newToken } from './token';

const SECRET = 'x'.repeat(40);

describe('the token', () => {
  it('is 43 base64url characters, and every new token is well formed', () => {
    for (let i = 0; i < 200; i++) {
      const token = newToken();
      expect(token).toHaveLength(43);
      expect(isWellFormedToken(token)).toBe(true);
    }
  });

  it('is never the same twice', () => {
    const tokens = new Set(Array.from({ length: 2000 }, () => newToken()));
    expect(tokens.size).toBe(2000);
  });

  it('refuses anything that is not that shape', () => {
    for (const bad of ['', 'short', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}=`, `${'a'.repeat(42)}/`, ` ${'a'.repeat(42)}`]) {
      expect(isWellFormedToken(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('the stored hash', () => {
  it('is 64 hex digits, and the same token and secret always give the same hash', () => {
    fc.assert(fc.property(fc.string({ minLength: 1, maxLength: 60 }), (token) => {
      const hash = hashToken(token, SECRET);
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(hashToken(token, SECRET)).toBe(hash);
    }), { numRuns: 200 });
  });

  it('changes with the secret, so a copy of the table alone opens nothing', () => {
    fc.assert(fc.property(fc.string({ minLength: 1, maxLength: 60 }), (token) => {
      expect(hashToken(token, SECRET)).not.toBe(hashToken(token, `${SECRET}y`));
    }), { numRuns: 200 });
  });

  it('never contains the token itself', () => {
    const token = newToken();
    expect(hashToken(token, SECRET)).not.toContain(token);
  });

  it('refuses a missing secret and a short one, with a code only', () => {
    expect(() => hashToken('t', '')).toThrow(new LinkError('secret_missing'));
    expect(() => hashToken('t', 'short')).toThrow(new LinkError('secret_too_short'));
    try { hashToken('t', 'short'); } catch (error) { expect((error as Error).message).toBe('secret_too_short'); }
  });
});
