import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proxy } from './proxy';
import { ACCESS_COOKIE, REFRESH_COOKIE } from './lib/staff/session';

const URL_BASE = 'https://db.example.test';
const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`;
const now = () => Math.floor(Date.now() / 1000);

function request(cookies: Record<string, string>) {
  const cookie = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  return new NextRequest('https://app.example.test/staff', { headers: cookie ? { cookie } : {} });
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', URL_BASE);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-public-key-0123456789');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the session refresh before a staff page', () => {
  it('does nothing while the access token is fresh', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const response = await proxy(request({ [ACCESS_COOKIE]: jwt(now() + 3600), [REFRESH_COOKIE]: 'r' }));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('with no refresh cookie, does nothing and calls nothing', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const response = await proxy(request({}));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('refreshes an expiring token, sets both cookies, and hands the page the new access token', async () => {
    const fresh = jwt(now() + 3600);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ access_token: fresh, refresh_token: 'r-new', expires_in: 3600 }), { status: 200 })));
    const response = await proxy(request({ [ACCESS_COOKIE]: jwt(now() + 5), [REFRESH_COOKIE]: 'r-old', lang: 'sw' }));
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${ACCESS_COOKIE}=${fresh}`);
    expect(setCookie).toContain(`${REFRESH_COOKIE}=r-new`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=lax');
    expect(response.headers.get('x-middleware-request-cookie') ?? '').toContain(`${ACCESS_COOKIE}=${fresh}`);
  });

  it('two requests with the same refresh token share one refresh call', async () => {
    const fresh = jwt(now() + 3600);
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ access_token: fresh, refresh_token: 'r-shared', expires_in: 3600 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);
    const stale = { [ACCESS_COOKIE]: jwt(now() - 10), [REFRESH_COOKIE]: 'r-both' };
    const [a, b] = await Promise.all([proxy(request(stale)), proxy(request(stale))]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(a.headers.get('set-cookie')).toContain('r-shared');
    expect(b.headers.get('set-cookie')).toContain('r-shared');
  });

  it('when the refresh is refused, clears both cookies so the page sends the user to sign in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })));
    const response = await proxy(request({ [ACCESS_COOKIE]: jwt(now() - 10), [REFRESH_COOKIE]: 'r-dead' }));
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${ACCESS_COOKIE}=;`);
    expect(setCookie).toContain(`${REFRESH_COOKIE}=;`);
    expect(setCookie).toContain('Max-Age=0');
    expect(setCookie).not.toContain('r-dead');
  });
});
