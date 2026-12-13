// The sign-in page's check: a signed-in staff member with a page gets that page; anyone else sees the form.
import { describe, expect, it, vi, beforeEach } from 'vitest';

const cookieStore = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (cookieStore.values.has(name) ? { name, value: cookieStore.values.get(name) } : undefined) }),
}));

const deps = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }));
vi.mock('./services', () => ({ staffServices: () => deps.current }));

import { landingIfSignedIn } from './require';

function signedInAs(role: string | null) {
  deps.current = {
    deps: () => ({
      userId: async (token: string) => (token === 'good-token' ? 'user-1' : null),
      roleOf: async () => role,
    }),
  };
}

beforeEach(() => {
  cookieStore.values.clear();
});

describe('the sign-in page for someone already signed in', () => {
  it('an officer goes to the queue, in both languages', async () => {
    cookieStore.values.set('staff_access', 'good-token');
    signedInAs('officer');
    await expect(landingIfSignedIn('en')).resolves.toBe('/staff/queue');
    await expect(landingIfSignedIn('sw')).resolves.toBe('/sw/staff/queue');
  });

  it('a signed-out visitor sees the form', async () => {
    signedInAs('officer');
    await expect(landingIfSignedIn('en')).resolves.toBeNull();
  });

  it('admin, who has no page yet, sees the form', async () => {
    cookieStore.values.set('staff_access', 'good-token');
    signedInAs('admin');
    await expect(landingIfSignedIn('en')).resolves.toBeNull();
  });
});
