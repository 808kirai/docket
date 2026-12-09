// Sign-in answers tell a wrong password, a pause asked by the service, and a broken or unreachable service apart.
// The existing auth tests cover the broken-service case; this file covers the pause.
import { describe, expect, it } from 'vitest';
import { createAuth } from './auth';
import { StaffError } from './errors';
import { t } from '../i18n';

const URL_BASE = 'https://auth.example.test';
const ANON = 'anon-key-public-0123456789';

const codeOf = async (work: Promise<unknown>) => {
  try { await work; return 'ok'; } catch (error) { return error instanceof StaffError ? error.code : `not a StaffError: ${String(error)}`; }
};
const status = (code: number) => (async () => new Response('{}', { status: code })) as typeof fetch;

describe('the sign-in answer for each kind of failure', () => {
  it('a pause asked by the service is rate_limited, not a wrong password and not a broken service', async () => {
    const auth = createAuth({ url: URL_BASE, anonKey: ANON, fetch: status(429) });
    expect(await codeOf(auth.signIn('officer@example.test', 'pw'))).toBe('rate_limited');
  });

  it('a wrong password is still invalid_credentials, and a server error is still auth_failed', async () => {
    expect(await codeOf(createAuth({ url: URL_BASE, anonKey: ANON, fetch: status(400) }).signIn('officer@example.test', 'pw'))).toBe('invalid_credentials');
    expect(await codeOf(createAuth({ url: URL_BASE, anonKey: ANON, fetch: status(503) }).signIn('officer@example.test', 'pw'))).toBe('auth_failed');
  });

  it('the pause has its own words, in English and Kiswahili, that do not blame the password', () => {
    for (const lang of ['en', 'sw'] as const) {
      const words = t(lang, 'staff.error.rate_limited');
      expect(words).not.toBe(t(lang, 'staff.error.invalid_credentials'));
      expect(words).not.toBe(t(lang, 'staff.error.auth_failed'));
    }
  });
});
