// R03: the call for an answer (route 53_4_cd) carries the working days the officer set. Any other route ignores them.
// The limit (60) and the default (10) are app values, not law.
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { RULES_VERSION, ROUTES } from '../rules/constants';
import type { Route } from '../rules/types';
import { applyRouteDecision, planRouteDecision } from './route';

const OFFICER = 'officer-1';
const REASON = 'A written reason, long enough.';
const call = (workingDays?: number | null) =>
  planRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'preliminary_enquiry', reason: '', officerId: OFFICER, ...(workingDays !== undefined ? { workingDays } : {}) });

describe('the working days on a call for an answer', () => {
  it('a call for an answer with working days carries them in the move', () => {
    expect(call(10)).toEqual({ ok: true, move: { caseId: 'c1', to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION, workingDays: 10 } });
    expect(call(APP_SETTINGS.maxAnswerWorkingDays)).toMatchObject({ ok: true, move: { workingDays: 60 } });
  });

  it('with no working days given, the move has no workingDays key at all', () => {
    const plan = call();
    expect(plan.ok && 'workingDays' in plan.move).toBe(false);
  });

  it('a bad value is refused with working_days_invalid', () => {
    for (const bad of [null, 0, -1, 61, 10.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(call(bad)).toEqual({ ok: false, errors: ['working_days_invalid'] });
    }
  });

  it('a call for an answer from IHADR carries them too', () => {
    const plan = planRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'ihadr', reason: '', officerId: OFFICER, workingDays: 15 });
    expect(plan).toMatchObject({ ok: true, move: { to: 'awaiting_advocate', workingDays: 15 } });
  });

  it('the route and status checks come first: a bad value on a route not allowed from the status gives that refusal', () => {
    expect(planRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'closed_recovered', reason: '', officerId: OFFICER, workingDays: 0 }))
      .toEqual({ ok: false, errors: ['route_not_allowed_from_status'] });
  });

  it('any other route ignores the field: no key in the move, and a bad value does not refuse it', () => {
    for (const workingDays of [10, null, 0]) {
      const plan = planRouteDecision({ caseId: 'c1', route: '53_4_b', from: 'preliminary_enquiry', reason: REASON, officerId: OFFICER, workingDays });
      expect(plan.ok).toBe(true);
      expect(plan.ok && 'workingDays' in plan.move).toBe(false);
    }
  });

  it('applyRouteDecision passes the working days to the one transition call', async () => {
    const transition = vi.fn(async () => 'awaiting_advocate');
    await applyRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'preliminary_enquiry', reason: '', officerId: OFFICER, workingDays: 12 }, { transition });
    expect(transition).toHaveBeenCalledWith({ caseId: 'c1', to: 'awaiting_advocate', reason: '', route: '53_4_cd', rulesVersion: RULES_VERSION, workingDays: 12 });
  });

  it('applyRouteDecision never calls the database when the working days are refused', async () => {
    const transition = vi.fn(async () => 'x');
    const out = await applyRouteDecision({ caseId: 'c1', route: '53_4_cd', from: 'preliminary_enquiry', reason: '', officerId: OFFICER, workingDays: 0 }, { transition });
    expect(out).toEqual({ ok: false, errors: ['working_days_invalid'] });
    expect(transition).not.toHaveBeenCalled();
  });

  it('property: a call for an answer is ok exactly when the working days are a whole number from 1 to the limit', () => {
    fc.assert(fc.property(fc.oneof(fc.integer({ min: -100, max: 200 }), fc.double({ noNaN: false })), (days) => {
      const plan = call(days);
      const valid = Number.isSafeInteger(days) && days >= 1 && days <= APP_SETTINGS.maxAnswerWorkingDays;
      expect(plan.ok).toBe(valid);
      if (plan.ok) expect(plan.move.workingDays).toBe(days);
    }));
  });

  it('property: on every other route the working days never change the plan', () => {
    const others = ROUTES.filter((r) => r !== '53_4_cd') as Route[];
    fc.assert(fc.property(fc.constantFrom(...others), fc.option(fc.integer({ min: -5, max: 100 }), { nil: null }), (route, workingDays) => {
      const without = planRouteDecision({ caseId: 'c', route, from: 'preliminary_enquiry', reason: REASON, officerId: OFFICER });
      const withDays = planRouteDecision({ caseId: 'c', route, from: 'preliminary_enquiry', reason: REASON, officerId: OFFICER, workingDays });
      expect(withDays).toEqual(without);
    }));
  });
});
