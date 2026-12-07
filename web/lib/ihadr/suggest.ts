// R04: the IHADR suggestion is an app heuristic, not the legal test. The Commission decides whether a matter
// is serious or aggravated; the officer decides what to do with this suggestion.
export interface IhadrInput {
  /** The complaint alleges dishonesty. */
  allegesDishonesty: boolean;
  /** The amount the advocate has admitted, in integer KES cents. */
  admittedCents: number;
  /** Complaints already made against the same advocate. */
  priorComplaints: number;
}

export interface IhadrSuggestion {
  suggest: boolean;
  /** Why it is not suggested: codes only, no text. Empty when it is suggested. */
  notSuggestedBecause: Array<'dishonesty' | 'nothing_admitted' | 'prior_complaints'>;
}

/** R04: suggest IHADR only if: no allegation of dishonesty, admitted amount > 0, and no prior complaints. */
export function suggestIhadr(input: IhadrInput): IhadrSuggestion {
  if (!Number.isSafeInteger(input.admittedCents) || input.admittedCents < 0) {
    throw new RangeError('Admitted amount is whole KES cents, zero or more');
  }
  if (!Number.isSafeInteger(input.priorComplaints) || input.priorComplaints < 0) {
    throw new RangeError('Prior complaints is a whole number, zero or more');
  }
  const notSuggestedBecause: IhadrSuggestion['notSuggestedBecause'] = [];
  if (input.allegesDishonesty) notSuggestedBecause.push('dishonesty');
  if (input.admittedCents <= 0) notSuggestedBecause.push('nothing_admitted');
  if (input.priorComplaints > 0) notSuggestedBecause.push('prior_complaints');
  return { suggest: notSuggestedBecause.length === 0, notSuggestedBecause };
}
