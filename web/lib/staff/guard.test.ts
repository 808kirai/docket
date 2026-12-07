import { describe, expect, it } from 'vitest';
import { checkStaff, STAFF_LOGIN_ROLES, STAFF_ROLES, type GuardDeps } from './guard';

/** Deps for one user: the token "good" belongs to user u1 with the given role. */
function deps(role: string | null, userId: string | null = 'u1'): GuardDeps & { lookups: number } {
  const d = {
    lookups: 0,
    async userId(token: string) { return token === 'good' ? userId : null; },
    async roleOf() { d.lookups++; return role; },
  };
  return d;
}

describe('who may use a staff page', () => {
  it('a missing or invalid token is signed out, and no role is read', async () => {
    const d = deps('officer');
    expect(await checkStaff(undefined, d)).toEqual({ status: 'signed_out' });
    expect(await checkStaff('forged', d)).toEqual({ status: 'signed_out' });
    expect(d.lookups).toBe(0);
  });

  it('a token whose user has no row is forbidden, not a crash', async () => {
    expect(await checkStaff('good', deps(null))).toEqual({ status: 'forbidden', role: null });
  });

  it('the three Commission roles may use the default pages', async () => {
    for (const role of ['officer', 'senior_officer', 'commissioner'] as const) {
      expect(await checkStaff('good', deps(role))).toEqual({ status: 'ok', userId: 'u1', role });
    }
    expect(STAFF_ROLES).toEqual(['officer', 'senior_officer', 'commissioner']);
  });

  it('an admin, an advocate or a complainant is forbidden on the default pages', async () => {
    for (const role of ['admin', 'advocate', 'complainant']) {
      expect(await checkStaff('good', deps(role))).toEqual({ status: 'forbidden', role });
    }
  });

  it('a page can allow admin explicitly (the dashboard does), and still refuse the others', async () => {
    const allowed = ['officer', 'senior_officer', 'commissioner', 'admin'] as const;
    expect(await checkStaff('good', deps('admin'), allowed)).toEqual({ status: 'ok', userId: 'u1', role: 'admin' });
    expect(await checkStaff('good', deps('advocate'), allowed)).toEqual({ status: 'forbidden', role: 'advocate' });
    expect(await checkStaff('good', deps('admin'))).toEqual({ status: 'forbidden', role: 'admin' });
  });

  it('an unknown role is forbidden even when the page allows everything it names', async () => {
    expect(await checkStaff('good', deps('superuser'), ['officer', 'superuser' as never])).toEqual({ status: 'forbidden', role: 'superuser' });
  });

  it('sign-in accepts the staff roles and admin, and never an advocate or complainant', () => {
    expect([...STAFF_LOGIN_ROLES].sort()).toEqual(['admin', 'commissioner', 'officer', 'senior_officer']);
  });
});
