// What the officer sees about who the complaint is against. The flags stored with the case (0016) are used when
// there are some. A case with no stored flags (the write after the save failed, or an older case) is screened again
// here, from its type: screenRespondent is a pure function, so the answer is the same. Nothing here changes the case.
import { screenRespondent } from '../rules';
import type { RespondentType } from '../rules/types';

export interface ScreeningView {
  flags: string[];
  /** The names the officer may choose from for an out-of-scope respondent. Suggestions only (R14). */
  redirectTo: readonly string[];
  /** True when the flags were worked out here, because none were stored. */
  recomputed: boolean;
}

export function screeningView(type: RespondentType, storedFlags: readonly string[]): ScreeningView {
  const screen = screenRespondent({ type, onRoll: null, linkedToFirm: false, practisingCertificateCurrent: null });
  return {
    flags: storedFlags.length > 0 ? [...storedFlags] : [...screen.flags],
    redirectTo: screen.redirectTo,
    recomputed: storedFlags.length === 0,
  };
}
