// The staff sign-in and sign-out actions, with the cookies, the redirect and the auth service faked.
// A staff user gets both cookies; anyone else gets none and the session ends on the auth service.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StaffError } from '../../../lib/staff/errors';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

const jar = vi.hoisted(() => ({ values: new Map<string, string>(), set: [] as { name: string; value: string; options: unknown }[], deleted: [] as string[] }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.values.has(name) ? { name, value: jar.values.get(name) } : undefined),
    set: (name: string, value: string, options: unknown) => { jar.set.push({ name, value, options }); jar.values.set(name, value); },
    delete: (name: string) => { jar.deleted.push(name); jar.values.delete(name); },
  }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const services = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
vi.mock('../../../lib/staff/services', () => ({ staffServices: () => services.current }));

import { signIn, signOut } from './actions';

type Role = 'officer' | 'senior_officer' | 'commissioner' | 'advocate' | 'complainant' | 'admin' | null;

function fakeServices(role: Role, options: { signInError?: unknown } = {}) {
  const auth = {
    signIn: vi.fn(async () => {
      if (options.signInError) throw options.signInError;
      return { accessToken: 'access-token-1', refreshToken: 'refresh-token-1' };
    }),
    signOut: vi.fn(async () => undefined),
    userId: vi.fn(async (token: string) => (token === 'access-token-1' ? 'user-1' : null)),
  };
  const deps = { userId: auth.userId, roleOf: vi.fn(async () => role) };
  services.current = { auth, deps: () => deps };
  return auth;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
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

beforeEach(() => {
  jar.values.clear();
  jar.set.length = 0;
  jar.deleted.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('signIn: only staff get a session', () => {
  it.each([['advocate'], ['complainant'], [null]] as const)('a %s signs in: no cookie is set, the session is ended, and the user is sent back with not_staff', async (role) => {
    const auth = fakeServices(role);
    const to = await redirectOf(signIn(form({ email: 'a@x.test', password: 'p', lang: 'en', next: '/staff/queue' })));
    expect(jar.set).toEqual([]);
    expect(auth.signOut).toHaveBeenCalledWith('access-token-1');
    expect(to).toBe('/staff/sign-in?error=not_staff&next=%2Fstaff%2Fqueue');
  });

  it('an admin may sign in (to manage accounts), so gets both cookies', async () => {
    fakeServices('admin');
    expect(await redirectOf(signIn(form({ email: 'd@x.test', password: 'p', lang: 'en', next: '' })))).toBe('/staff');
    expect(jar.set.map((c) => c.name)).toEqual(['staff_access', 'staff_refresh']);
  });

  it('an officer gets both cookies, httpOnly and SameSite=Lax, and is sent to the safe next path', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    fakeServices('officer');
    const to = await redirectOf(signIn(form({ email: 'o@x.test', password: 'p', lang: 'en', next: '/staff/queue' })));
    expect(to).toBe('/staff/queue');
    expect(jar.set.map((c) => c.name)).toEqual(['staff_access', 'staff_refresh']);
    for (const cookie of jar.set) expect(cookie.options).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: true, path: '/' });
  });

  it.each(['//evil.test', 'https://evil.test', '/staff/../x'])('a hostile next (%s) ends on the staff home', async (next) => {
    fakeServices('senior_officer');
    expect(await redirectOf(signIn(form({ email: 'o@x.test', password: 'p', lang: 'en', next })))).toBe('/staff');
  });

  it('a Kiswahili user goes to the Kiswahili home, and a refused sign-in returns to the Kiswahili sign-in page', async () => {
    fakeServices('officer');
    expect(await redirectOf(signIn(form({ email: 'o@x.test', password: 'p', lang: 'sw', next: '' })))).toBe('/sw/staff');
    fakeServices('advocate');
    expect(await redirectOf(signIn(form({ email: 'a@x.test', password: 'p', lang: 'sw', next: '' })))).toMatch(/^\/sw\/staff\/sign-in\?error=not_staff/);
  });

  it('a wrong password gets the same kind of refusal page, with the code only and no cookie', async () => {
    fakeServices(null, { signInError: new StaffError('invalid_credentials') });
    const to = await redirectOf(signIn(form({ email: 'a@x.test', password: 'wrong', lang: 'en', next: '' })));
    expect(to).toMatch(/^\/staff\/sign-in\?error=invalid_credentials/);
    expect(jar.set).toEqual([]);
  });
});

describe('signOut', () => {
  it('ends the session on the auth service, clears both cookies, and goes to sign-in', async () => {
    const auth = fakeServices('officer');
    jar.values.set('staff_access', 'access-token-1');
    const to = await redirectOf(signOut(form({ lang: 'en' })));
    expect(auth.signOut).toHaveBeenCalledWith('access-token-1');
    expect(jar.deleted.sort()).toEqual(['staff_access', 'staff_refresh']);
    expect(to).toBe('/staff/sign-in');
  });
});
