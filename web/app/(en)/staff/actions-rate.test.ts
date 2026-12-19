// Staff sign-in and the shared rate limit: the database's answer comes from a fake fetch, the auth service is a fake.
// Refused gives rate_limited without sending the password anywhere; allowed goes on to sign in; a failing
// rate-limit call fails open. The address is hashed before the database sees it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

const fake = vi.hoisted(() => ({
  headers: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  set: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: fake.headers, cookies: async () => ({ set: fake.set }) }));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new RedirectSignal(to); } }));
vi.mock('../../../lib/staff/services', () => ({
  staffServices: () => ({
    auth: { signIn: fake.signIn, signOut: fake.signOut },
    deps: () => ({ userId: async () => 'user-1', roleOf: async () => 'officer' }),
  }),
}));

import { signIn } from './actions';

// Invented values only.
const IP = '203.0.113.9';
const EMAIL = 'officer@example.test';
const PASSWORD = 'not-a-real-password';

function form(): FormData {
  const data = new FormData();
  data.set('email', EMAIL);
  data.set('password', PASSWORD);
  data.set('lang', 'en');
  data.set('next', '/staff/queue');
  return data;
}

async function redirectOf(work: Promise<void>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

function rateDb(answer: () => Response | Promise<Response>) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    expect(init?.method).toBe('POST');
    expect(url).toBe('https://project.example.test/rest/v1/rpc/hit_rate_limit');
    return answer();
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('RATE_LIMIT_SECRET', 'q'.repeat(40));
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');
  fake.headers.mockResolvedValue(new Headers({ 'x-forwarded-for': `${IP}, 10.0.0.1` }));
  fake.signIn.mockResolvedValue({ accessToken: 'access-token-1', refreshToken: 'refresh-token-1' });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('staff sign-in and the shared rate limit', () => {
  it('refused: sends the user back with rate_limited and never tries the password', async () => {
    rateDb(() => new Response('false', { status: 200 }));
    expect(await redirectOf(signIn(form()))).toBe('/staff/sign-in?error=rate_limited&next=%2Fstaff%2Fqueue');
    expect(fake.signIn).not.toHaveBeenCalled();
    expect(fake.set).not.toHaveBeenCalled();
  });

  it('allowed: counts the hashed address once, then signs in', async () => {
    const fetchFn = rateDb(() => new Response('true', { status: 200 }));
    expect(await redirectOf(signIn(form()))).toBe('/staff/queue');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const body = String(fetchFn.mock.calls[0]![1]?.body);
    expect(body).toMatch(/"p_key":"staff_signin_ip:[0-9a-f]{64}"/);
    expect(body).not.toContain(IP);
    expect(body).not.toContain(EMAIL);
    expect(body).not.toContain(PASSWORD);
    expect(fake.signIn).toHaveBeenCalledWith(EMAIL, PASSWORD);
  });

  it('fails open: a database error still lets a staff member sign in', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    rateDb(() => new Response('{}', { status: 500 }));
    expect(await redirectOf(signIn(form()))).toBe('/staff/queue');
    expect(fake.signIn).toHaveBeenCalledTimes(1);
  });
});
