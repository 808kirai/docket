// A stored suggestion the panel cannot read (no route the officer can choose) is shown as unreadable, with no
// accept or override. A readable one keeps its route. Kept apart from suggestions.test.ts, which is unchanged.
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../rules/constants';
import { readableRoute } from './suggestions';

describe('which suggestions the panel can show as a route', () => {
  it('returns the route of a suggestion that proposes one the officer can choose', () => {
    expect(readableRoute({ route: '53_4_cd', reason: 'x' }, ROUTES)).toBe('53_4_cd');
  });

  it('returns null for a stored answer with no route, a route that is not one of the choices, or no object at all', () => {
    expect(readableRoute({ reason: 'no route here' }, ROUTES)).toBeNull();
    expect(readableRoute({ route: 'not_a_route' }, ROUTES)).toBeNull();
    expect(readableRoute({ route: 42 }, ROUTES)).toBeNull();
    expect(readableRoute(null, ROUTES)).toBeNull();
    expect(readableRoute('53_4_cd', ROUTES)).toBeNull();
  });
});
