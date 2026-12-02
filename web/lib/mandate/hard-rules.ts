// The rules come first. Before any model is asked, the code works out what the rules already settle.
// Nothing here decides for the officer; every result is a suggestion, and the officer confirms it.
//   R14: a judge, a magistrate, court staff or State Counsel: suggest out_of_scope_other_body
//   R15: a person who is not on the Roll: suggest redirect_not_advocate
//   R20: a fraud or forgery allegation: the flag is added, and the officer is shown both options
// R14, R15 and R20 are not ranked against each other. When more than one applies, all are shown.
// The screening itself is screenRespondent() in lib/rules. This file only maps its result to a suggestion.
import { screenRespondent } from '../rules';
import type { RespondentInput, Route } from '../rules/types';

export type HardOutcome =
  | { kind: 'rule_route'; route: Route; flags: string[]; bothOptions: boolean }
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

  let route: Route | null = null;
  if (screen.outcome === 'suggest_redirect') {
    if (screen.flags.includes('R14_OUT_OF_SCOPE_RESPONDENT')) route = 'out_of_scope_other_body';
    else if (screen.flags.includes('R15_NOT_ON_ROLL')) route = 'redirect_not_advocate';
  }
  if (route !== null) return { kind: 'rule_route', route, flags, bothOptions: input.allegesForgeryOrFraud };
  if (input.allegesForgeryOrFraud) return { kind: 'both_options', flags };
  return { kind: 'open', flags };
}
