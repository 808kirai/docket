// Each dashboard case's suggested route is one the case panel knows. The full check that a seeded suggestion parses
// with the mandate schema is in web/lib/mandate/seeded-suggestion.test.ts (zod is installed with the web package).
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../web/lib/rules/constants';
import { DASHBOARD_CASES, eventsOf, suggestedRouteOf } from '../seed/dashboard';

const DEMO_DATE = '2026-12-10';

describe('the suggested route of each dashboard case', () => {
  it.each(DASHBOARD_CASES.map((spec, i) => [`case ${i + 1}`, spec] as const))(
    '%s proposes a route the case panel can read',
    (_name, spec) => {
      expect(ROUTES).toContain(suggestedRouteOf(eventsOf(spec, DEMO_DATE)));
    },
  );

  it('a case with no route yet still proposes a route the panel can read', () => {
    expect(ROUTES).toContain(suggestedRouteOf([{ status: 'received', at: '2026-12-01T06:00:00Z', step: null }]));
  });

  it('with two route steps, the proposal is the last one', () => {
    const events = [
      { status: 'received' as const, at: '2026-12-01T06:00:00Z', step: null },
      { status: 'awaiting_advocate' as const, at: '2026-12-02T06:00:00Z', step: { to: 'awaiting_advocate' as const, days: 1, by: 'officer' as const, route: '53_4_a' as const } },
      { status: 'preliminary_enquiry' as const, at: '2026-12-03T06:00:00Z', step: { to: 'preliminary_enquiry' as const, days: 1, by: 'officer' as const, route: '53_4_cd' as const } },
    ];
    expect(suggestedRouteOf(events)).toBe('53_4_cd');
  });
});
