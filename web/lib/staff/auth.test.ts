import { describe, expect, it } from 'vitest';
import { createAuth } from './auth';
import { StaffError } from './errors';

const URL_BASE = 'https://auth.example.test';
const ANON = 'anon-key-public-0123456789';
const PASSWORD = 'Pa55-word-do-not-leak';

function fake(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond(url, init);
  }) as typeof fetch;
  return { fetchFn, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = { access_token: 'acc.token.value', refresh_token: 'ref-token-value', expires_in: 3600, user: { id: 'u1' } };
const codeOf = async (work: Promise<unknown>) => {
  try { await work; return 'ok'; } catch (error) { return error instanceof StaffError ? error.code : `not a StaffError: ${String(error)}`; }
};

describe('signing in', () => {
  it('returns the session, with the expiry from the auth service', async () => {
    const { fetchFn, calls } = fake(() => json(session));
    const auth = createAuth({ url: `${URL_BASE}/`, anonKey: ANON, fetch: fetchFn, now: () => 1_000 });
    const tokens = await auth.signIn('officer@example.test', PASSWORD);
    expect(tokens).toEqual({ accessToken: 'acc.token.value', refreshToken: 'ref-token-value', expiresAt: 1_000 + 3_600_000 });
    expect(calls[0]!.url).toBe(`${URL_BASE}/auth/v1/token?grant_type=password`);
    expect((calls[0]!.init.headers as Record<string, string>).apikey).toBe(ANON);
    expect(calls[0]!.url).not.toContain(PASSWORD);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400)).fetchFn });
    expect(await codeOf(wrong.signIn('officer@example.test', PASSWORD))).toBe('invalid_credentials');
    const unknown = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({ msg: 'User not found' }, 400)).fetchFn });
    expect(await codeOf(unknown.signIn('nobody@example.test', PASSWORD))).toBe('invalid_credentials');
  });

  it('refuses a malformed email or an empty password without calling the service', async () => {
    const { fetchFn, calls } = fake(() => json(session));
    const auth = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fetchFn });
    expect(await codeOf(auth.signIn('not-an-email', PASSWORD))).toBe('invalid_credentials');
    expect(await codeOf(auth.signIn('officer@example.test', ''))).toBe('invalid_credentials');
    expect(calls).toEqual([]);
  });

  it('reports a failing service as auth_failed, and an unreadable reply as well', async () => {
    const down = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({ message: 'internal stack trace' }, 500)).fetchFn });
    expect(await codeOf(down.signIn('officer@example.test', PASSWORD))).toBe('auth_failed');
    const unreachable = createAuth({ url: URL_BASE, anonKey: ANON, fetch: (async () => { throw new Error(`socket ${PASSWORD}`); }) as typeof fetch });
    expect(await codeOf(unreachable.signIn('officer@example.test', PASSWORD))).toBe('auth_failed');
    const empty = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({ nothing: true })).fetchFn });
    expect(await codeOf(empty.signIn('officer@example.test', PASSWORD))).toBe('auth_failed');
  });

  it('never puts the password or the service text into an error', async () => {
    const auth = createAuth({ url: URL_BASE, anonKey: ANON, fetch: (async () => { throw new Error(`socket ${PASSWORD}`); }) as typeof fetch });
    try { await auth.signIn('officer@example.test', PASSWORD); } catch (error) {
      expect((error as Error).message).toBe('auth_failed');
      expect(JSON.stringify(error)).not.toContain(PASSWORD);
    }
  });
});

describe('refreshing and checking a token', () => {
  it('a refused refresh token is session_ended; a failing service is auth_failed', async () => {
    const refused = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({ error: 'invalid_grant' }, 400)).fetchFn });
    expect(await codeOf(refused.refresh('old'))).toBe('session_ended');
    const down = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({}, 503)).fetchFn });
    expect(await codeOf(down.refresh('old'))).toBe('auth_failed');
  });

  it('the user id of a valid token, and null for an invalid one', async () => {
    const ok = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({ id: 'user-1' })).fetchFn });
    expect(await ok.userId('t')).toBe('user-1');
    const bad = createAuth({ url: URL_BASE, anonKey: ANON, fetch: fake(() => json({ msg: 'bad jwt' }, 401)).fetchFn });
    expect(await bad.userId('t')).toBeNull();
  });

  it('sign-out never throws, even when the service is down', async () => {
    const down = createAuth({ url: URL_BASE, anonKey: ANON, fetch: (async () => { throw new Error('down'); }) as typeof fetch });
    await expect(down.signOut('t')).resolves.toBeUndefined();
  });
});
