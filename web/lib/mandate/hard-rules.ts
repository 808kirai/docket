// The rules come first. Before any model is asked, the code works out what the rules already settle:
//   R14: a judge, a magistrate, court staff or State Counsel is out of scope (route out_of_scope_other_body)
//   R15: a person who is not on the Roll is redirected (route redirect_not_advocate)
//   R20: a fraud or forgery allegation is never routed automatically: the officer sees both options
// The screening itself is screenRespondent() in lib/rules. This file only maps its result to a route.
import { screenRespondent } from '../rules';
import type { RespondentInput } from '../rules/types';
import type { Route } from '../rules/types';

export type HardOutcome =
  | { kind: 'rule_route'; route: Route; flags: string[] }
  | { kind: 'both_options'; flags: string[] }
  | { kind: 'open'; flags: string[] };

export interface HardInput {
  respondent: RespondentInput;
  /** R20: the complaint alleges fraud or forgery. Set by the caller from the complaint's own flags. */
  allegesForgeryOrFraud: boolean;
}

export function hardOutcome(input: HardInput): HardOutcome {
  const screen = screenRespondent(input.respondent);
  const flags = [...screen.flags] as string[];
  if (input.allegesForgeryOrFraud) flags.push('R20_FORGERY_OR_FRAUD');

  if (screen.outcome === 'suggest_redirect') {
    if (screen.flags.includes('R14_OUT_OF_SCOPE_RESPONDENT')) return { kind: 'rule_route', route: 'out_of_scope_other_body', flags };
    if (screen.flags.includes('R15_NOT_ON_ROLL')) return { kind: 'rule_route', route: 'redirect_not_advocate', flags };
  }
  if (input.allegesForgeryOrFraud) return { kind: 'both_options', flags };
  return { kind: 'open', flags };
}
