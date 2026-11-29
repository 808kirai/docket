import { CASE_STATUSES, ROUTES } from './constants';

export type Route = (typeof ROUTES)[number];
export type CaseStatus = (typeof CASE_STATUSES)[number];
export type LineStatus = 'claimed' | 'admitted' | 'disputed' | 'unanswered';

export interface LedgerLine { id: string; amountCents: number; status: LineStatus }
export interface LedgerTotals {
  claimedCents: number; admittedCents: number; disputedCents: number;
  unansweredCents: number; totalCents: number;
}

export type RuleCode =
  | 'R02_OFFICER_REQUIRED' | 'R02_REASON_REQUIRED'
  | 'R05_CAPPED' | 'R05_NO_LOSS_SHOWN' | 'R17_CONSIDER_OTHER_ROUTES'
  | 'R07_CIVIL_SUIT_BAR' | 'R07_NOT_SURRENDER_MATTER' | 'R07_NOTHING_UNDISPUTED'
  | 'R14_OUT_OF_SCOPE_RESPONDENT'
  | 'R15_NOT_ON_ROLL' | 'R15_NO_CURRENT_PC' | 'R15_VERIFICATION_PENDING';

export interface SurrenderInput {
  matter: 'surrender_of_funds_or_property' | 'other';
  civilSuitFiled: boolean;
  lines: LedgerLine[];
}
/** amountCents is always the admitted total; `allowed` says whether a 6B draft may be made. */
export interface SurrenderResult { allowed: boolean; amountCents: number; reasons: RuleCode[] }

export interface CompensationInput {
  requestedCents: number;
  lossShown: boolean;
  /** Earlier s.53(6) awards on the same complaint. The cap applies per complaint. Default 0. */
  alreadyAwardedCents?: number;
}
export interface CompensationResult { awardableCents: number; capped: boolean; reasons: RuleCode[] }

export type RespondentType =
  | 'advocate' | 'firm' | 'firm_employee'
  | 'judge' | 'magistrate' | 'court_staff' | 'state_counsel';
export interface RespondentInput {
  type: RespondentType;
  onRoll: boolean | null;              // null = not verified yet
  linkedToFirm: boolean;               // member or employee of a firm of advocates
  practisingCertificateCurrent: boolean | null;
}
export interface ScreenResult {
  outcome: 'in_scope' | 'suggest_redirect' | 'officer_review'; // never "rejected"
  redirectTo: string[];
  flags: RuleCode[];
  requiresOfficerConfirmation: boolean;
}

export interface Actor { type: 'officer' | 'ai' | 'system'; id: string | null }
export interface RouteDecision { route: Route; actor: Actor; reason: string }
export interface ValidationResult { valid: boolean; errors: RuleCode[] }

export interface IhadrInput {
  allegesDishonesty: boolean; admittedCents: number; priorComplaintsAgainstAdvocate: number;
}
export interface IhadrSuggestion { suggest: boolean; basis: 'app_heuristic'; decidedBy: 'officer' }
