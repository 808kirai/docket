// Africa's Talking does not sign its callbacks, so each callback URL carries a secret path segment
// (AT_CALLBACK_SECRET, from the environment). The comparison is constant-time. A missing or short secret
// refuses every callback.
// HOSTING GAP: an IP allowlist for Africa's Talking callback addresses is also needed at the host.
import { timingSafeEqual } from 'node:crypto';

const MIN_SECRET_LENGTH = 32;

export function callbackAuthorised(given: string, expected: string | undefined): boolean {
  if (!expected || expected.length < MIN_SECRET_LENGTH) return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    timingSafeEqual(b, b); // same work for a wrong length
    return false;
  }
  return timingSafeEqual(a, b);
}
