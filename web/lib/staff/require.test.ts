// The guard every staff page calls first: no session or a bad token goes to sign-in with the page to
// return to; a signed-in user without an allowed role is told so (not redirected); an allowed user gets through.
import { describe, expect, it, vi } from 'vitest';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

const cookieStore = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (cookieStore.values.has(name) ? { name, value: cookieStore.values.get(name) } : undefined) }),
}));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new RedirectSignal(to); } }));

const deps = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
vi.mock('./services', () => ({ staffServices: () => deps.current }));

import { requireStaff } from './require';

function signedInAs(role: string | null, valid = true) {
  deps.current = {
    deps: () => ({
      userId: async (token: string) => (valid && token === 'good-token' ? 'user-1' : null),
      roleOf: async () => role,
    }),
  };
}

async function redirectOf(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

describe('requireStaff', () => {
  it('no session: sends the visitor to the English sign-in, with the encoded page to return to', async () => {
    cookieStore.values.clear();
    signedInAs('officer');
    expect(await redirectOf(requireStaff('en', '/staff/queue'))).toBe('/staff/sign-in?next=%2Fstaff%2Fqueue');
  });

  it('no session: sends a Kiswahili visitor to the Kiswahili sign-in', async () => {
    cookieStore.values.clear();
    signedInAs('officer');
    expect(await redirectOf(requireStaff('sw', '/sw/staff/queue'))).toBe('/sw/staff/sign-in?next=%2Fsw%2Fstaff%2Fqueue');
  });

  it('an invalid token is treated as no session: redirected to sign-in', async () => {
    cookieStore.values.set('staff_access', 'bad-token');
    signedInAs('officer', false);
    expect(await redirectOf(requireStaff('en', '/staff'))).toMatch(/^\/staff\/sign-in\?next=/);
  });

  it('a signed-in user without an allowed role is returned as forbidden, not redirected', async () => {
    cookieStore.values.set('staff_access', 'good-token');
    signedInAs('advocate');
    expect(await requireStaff('en', '/staff/queue', ['officer', 'senior_officer'])).toEqual({ status: 'forbidden', role: 'advocate' });
  });

  it('an allowed user is returned as ok, with the user id and role', async () => {
    cookieStore.values.set('staff_access', 'good-token');
    signedInAs('officer');
    expect(await requireStaff('en', '/staff/queue', ['officer', 'senior_officer'])).toEqual({ status: 'ok', userId: 'user-1', role: 'officer' });
  });
});
