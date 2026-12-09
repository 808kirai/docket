import { describe, expect, it } from 'vitest';
import { signInErrorKey } from './error-keys';

describe('the sign-in page message for each error code', () => {
  it('rate_limited has its own message', () => {
    expect(signInErrorKey('rate_limited')).toBe('staff.error.rate_limited');
  });

  it('each other code has its own message', () => {
    expect(signInErrorKey('auth_failed')).toBe('staff.error.auth_failed');
    expect(signInErrorKey('invalid_credentials')).toBe('staff.error.invalid_credentials');
    expect(signInErrorKey('not_staff')).toBe('staff.error.not_staff');
    expect(signInErrorKey('session_ended')).toBe('staff.error.session_ended');
  });

  it('an unknown code, including an inherited property name, shows the auth_failed message', () => {
    expect(signInErrorKey('no_such_code')).toBe('staff.error.auth_failed');
    expect(signInErrorKey('constructor')).toBe('staff.error.auth_failed');
    expect(signInErrorKey('')).toBe('staff.error.auth_failed');
  });
});
