// A route decision made by a named officer (R02, G1). The checks run in this order: the rules engine
// validates the decision, the rules engine gives the status the route leads to, and only then is the
// database asked to move the case (transition_case, the only function that moves a status). The database
// checks the same things again; this file gives the officer the reason before the database refuses.
import { RULES_VERSION } from '../rules/constants';
import { statusForRoute, validateRouteDecision } from '../rules/index';
import type { CaseStatus, Route } from '../rules/types';
import { ROUTES } from '../rules/constants';
import { isWorkingDays } from './working-days';

export interface RouteInput {
  caseId: string;
  route: string;
  from: CaseStatus;
  reason: string;
  officerId: string | null;
  /**
   * R03: the working days the advocate has to answer, for route 53_4_cd only. Left out: the move is made as before,
   * with no deadline. null: the officer typed something that is not a whole number of working days.
   */
  workingDays?: number | null;
}

export interface RouteMove {
  caseId: string;
  to: CaseStatus;
  reason: string;
  route: Route;
  rulesVersion: string;
  /** R03: present only on a call for an answer (53_4_cd) that carries its working days. */
  workingDays?: number;
}

export type RoutePlan = { ok: true; move: RouteMove } | { ok: false; errors: string[] };

export function planRouteDecision(input: RouteInput): RoutePlan {
  if (!(ROUTES as readonly string[]).includes(input.route)) return { ok: false, errors: ['route_unknown'] };
  const route = input.route as Route;
  const check = validateRouteDecision({ route, actor: { type: 'officer', id: input.officerId }, reason: input.reason });
  if (!check.valid) return { ok: false, errors: [...check.errors] };
  let to: CaseStatus;
  try {
    to = statusForRoute(route, input.from);
  } catch {
    return { ok: false, errors: ['route_not_allowed_from_status'] };
  }
  // The working days matter only when the officer calls for an answer; any other route ignores them.
  const workingDays = route === '53_4_cd' ? input.workingDays : undefined;
  if (workingDays === null || (workingDays !== undefined && !isWorkingDays(workingDays))) {
    return { ok: false, errors: ['working_days_invalid'] };
  }
  return {
    ok: true,
    move: {
      caseId: input.caseId, to, reason: input.reason.trim(), route, rulesVersion: RULES_VERSION,
      ...(workingDays !== undefined ? { workingDays } : {}),
    },
  };
}

/** The one call that moves a case: transition_case, as the signed-in officer. */
export interface MoveDeps {
  transition(move: RouteMove): Promise<string>;
}

export async function applyRouteDecision(input: RouteInput, deps: MoveDeps): Promise<RoutePlan & { status?: string }> {
  const plan = planRouteDecision(input);
  if (!plan.ok) return plan;
  const status = await deps.transition(plan.move);
  return { ...plan, status };
}
