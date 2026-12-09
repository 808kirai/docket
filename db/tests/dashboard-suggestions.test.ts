// The made-up suggestions on the dashboard cases are in the shape the case panel reads (web/lib/mandate/record.ts
// and web/components/officer-pages.tsx): a route the panel can read, and a suggestion that parses with the
// mandate's schema. A seeded row that does not parse shows on the case page as "could not be read".
import { describe, expect, it } from 'vitest';
import { FIXTURE_SOURCES } from '../../web/lib/mandate/fixture-corpus';
import { RouteSuggestionSchema } from '../../web/lib/mandate/schema';
import { readableRoute, visibleSuggestions } from '../../web/lib/officer/suggestions';
import { ROUTES } from '../../web/lib/rules/constants';
import { DASHBOARD_CASES, eventsOf, SEEDED_QUOTE, seededSuggestionOutput, suggestedRouteOf } from '../seed/dashboard';

const DEMO_DATE = '2026-12-10';

describe('each seeded suggestion is a suggestion the case panel can read', () => {
  it.each(DASHBOARD_CASES.map((spec, i) => [`case ${i + 1}`, spec] as const))(
    'the suggestion of %s parses with the mandate schema and is shown as a route',
    (_name, spec) => {
      const route = suggestedRouteOf(eventsOf(spec, DEMO_DATE));
      const output = seededSuggestionOutput(route);
      expect(RouteSuggestionSchema.safeParse(output.suggestion).success).toBe(true);
      expect(readableRoute(output, ROUTES)).toBe(route);
      expect(visibleSuggestions([{ output }])).toHaveLength(1);
    },
  );

  it('every route the panel knows gives a readable, parsing suggestion', () => {
    for (const route of ROUTES) {
      const output = seededSuggestionOutput(route);
      expect(RouteSuggestionSchema.safeParse(output.suggestion).success, route).toBe(true);
      expect(readableRoute(output, ROUTES), route).toBe(route);
      expect(output.status).toBe('suggested');
    }
  });

  it('the seeded citation is a sentence of the fixture corpus, quoted word for word', () => {
    expect(FIXTURE_SOURCES.some((source) => source.text.includes(SEEDED_QUOTE))).toBe(true);
  });

  it('a case with no route yet still gets a route the panel can read', () => {
    const route = suggestedRouteOf([{ status: 'received', at: '2026-12-01T06:00:00Z', step: null }]);
    expect(ROUTES).toContain(route);
  });
});
