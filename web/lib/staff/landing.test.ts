// Where a signed-in staff member lands. Officers and senior officers get the queue, the commissioner the dashboard;
// admin has no working page yet and keeps the menu; a signed-out or forbidden visitor is not sent anywhere.
import { describe, expect, it } from 'vitest';
import { DASHBOARD_ROLES } from '../../app/(en)/staff/dashboard/roles';
import { landingFor, landingForResult } from './landing';

describe('the page a role lands on', () => {
  it.each([
    ['officer', 'en', '/staff/queue'],
    ['officer', 'sw', '/sw/staff/queue'],
    ['senior_officer', 'en', '/staff/queue'],
    ['senior_officer', 'sw', '/sw/staff/queue'],
    ['commissioner', 'en', '/staff/dashboard'],
    ['commissioner', 'sw', '/sw/staff/dashboard'],
  ] as const)('%s in %s goes to %s', (role, lang, path) => {
    expect(landingFor(role, lang)).toBe(path);
  });

  it('admin has no working page, so it stays on the menu', () => {
    expect(landingFor('admin', 'en')).toBeNull();
    expect(landingFor('admin', 'sw')).toBeNull();
  });

  it('a commissioner lands on a dashboard the commissioner is allowed to open', () => {
    expect(DASHBOARD_ROLES).toContain('commissioner');
  });
});

describe('the landing for a guard result', () => {
  it('an allowed staff member goes to their page', () => {
    expect(landingForResult({ status: 'ok', userId: 'u1', role: 'officer' }, 'en')).toBe('/staff/queue');
  });

  it('a signed-out visitor and a forbidden one are not sent anywhere', () => {
    expect(landingForResult({ status: 'signed_out' }, 'en')).toBeNull();
    expect(landingForResult({ status: 'forbidden', role: 'advocate' }, 'sw')).toBeNull();
  });
});
