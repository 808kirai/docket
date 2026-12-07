import { describe, expect, it } from 'vitest';
import { callbackAuthorised } from './callback-auth';

const SECRET = 'a'.repeat(40);

describe('the Africa\'s Talking callback secret', () => {
  it('accepts the exact secret', () => {
    expect(callbackAuthorised(SECRET, SECRET)).toBe(true);
  });
  it('refuses a wrong secret, a prefix, and a wrong length', () => {
    expect(callbackAuthorised('b'.repeat(40), SECRET)).toBe(false);
    expect(callbackAuthorised(SECRET.slice(0, 39), SECRET)).toBe(false);
    expect(callbackAuthorised(SECRET + 'a', SECRET)).toBe(false);
    expect(callbackAuthorised('', SECRET)).toBe(false);
  });
  it('refuses everything when the secret is missing or shorter than 32 characters', () => {
    expect(callbackAuthorised('', undefined)).toBe(false);
    expect(callbackAuthorised('short', 'short')).toBe(false);
  });
});
