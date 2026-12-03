import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { RULES_VERSION, ROUTES, ROUTE_ALLOWED_FROM, ROUTES_NEEDING_REASON, CASE_STATUSES } from '../rules/constants';
import type { CaseStatus, Route } from '../rules/types';
import { applyRouteDecision, planRouteDecision } from './route';

const OFFICER = 'officer-1';
const REASON = 'A written reason, long enough.';

describe('a route decision', () => {
  it('a route from an allowed status is planned with the status it leads to and the rules version', () => {
    const plan = planRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'preliminary_enquiry', reason: '', officerId: OFFICER });
    expect(plan).toEqual({ ok: true, move: { caseId: 'c1', to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION } });
  });

  it('a route that needs a reason is refused under 10 characters, and the reason is trimmed before it is sent', () => {
    expect(planRouteDecision({ caseId: 'c1', route: '53_4_a', from: 'preliminary_enquiry', reason: '  short  ', officerId: OFFICER }))
      .toEqual({ ok: false, errors: ['R02_REASON_REQUIRED'] });
    const ok = planRouteDecision({ caseId: 'c1', route: '53_4_a', from: 'preliminary_enquiry', reason: `  ${REASON}  `, officerId: OFFICER });
    expect(ok.ok && ok.move.reason).toBe(REASON);
  });

  it('a route with no officer is refused (R02)', () => {
    expect(planRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'preliminary_enquiry', reason: '', officerId: null }))
      .toEqual({ ok: false, errors: ['R02_OFFICER_REQUIRED'] });
  });

  it('a route that cannot be chosen from the current status is refused, and an unknown route name too', () => {
    expect(planRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'closed_recovered', reason: '', officerId: OFFICER }))
      .toEqual({ ok: false, errors: ['route_not_allowed_from_status'] });
    expect(planRouteDecision({ caseId: 'c1', route: 'made_up', from: 'received', reason: REASON, officerId: OFFICER }))
      .toEqual({ ok: false, errors: ['route_unknown'] });
  });

  it('property: a plan is ok exactly when the route is allowed from the status and the reason is long enough when one is needed', () => {
    fc.assert(fc.property(fc.constantFrom(...ROUTES), fc.constantFrom(...CASE_STATUSES), fc.string({ maxLength: 30 }), (route, from, reason) => {
      const plan = planRouteDecision({ caseId: 'c', route, from: from as CaseStatus, reason, officerId: OFFICER });
      const allowed = (ROUTE_ALLOWED_FROM[route as Route] as readonly string[]).includes(from);
      const needsReason = (ROUTES_NEEDING_REASON as readonly string[]).includes(route);
      const longEnough = reason.trim().length >= 10;
      expect(plan.ok).toBe(allowed && (!needsReason || longEnough));
    }));
  });

  it('applyRouteDecision moves the case through the one transition call, with the planned arguments', async () => {
    const transition = vi.fn(async () => 'awaiting_advocate');
    const out = await applyRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'preliminary_enquiry', reason: '', officerId: OFFICER }, { transition });
    expect(transition).toHaveBeenCalledWith({ caseId: 'c1', to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION });
    expect(out).toMatchObject({ ok: true, status: 'awaiting_advocate' });
  });

  it('applyRouteDecision never calls the database when the plan is refused', async () => {
    const transition = vi.fn(async () => 'x');
    const out = await applyRouteDecision({ caseId: 'c1', route: '53_4_a', from: 'preliminary_enquiry', reason: 'no', officerId: OFFICER }, { transition });
    expect(out.ok).toBe(false);
    expect(transition).not.toHaveBeenCalled();
  });
});
