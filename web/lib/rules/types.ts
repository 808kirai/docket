import { CASE_STATUSES, ROUTES } from './constants';

export type Route = (typeof ROUTES)[number];
export type CaseStatus = (typeof CASE_STATUSES)[number];
// Fix 1, layer 1: the money trail. Amounts are positive; the sign comes from the direction.
export type FlowDirection =
  | 'client_to_advocate' | 'third_party_to_advocate'
  | 'advocate_to_client' | 'advocate_to_third_party';
export interface MoneyMovement {
  id: string; amountCents: number; direction: FlowDirection;
  occurredOn: string;   // 'YYYY-MM-DD', Nairobi date
  sourceRef: string;    // e.g. 'doc:7f3a#row:12' — every figure links to its evidence
}

// Fix 1, layer 2: claim lines with partial admission. Only this layer feeds s.53(6B).
export type LineStatus = 'claimed' | 'admitted' | 'partly_admitted' | 'disputed' | 'unanswered';
export type NotAdmittedReason =
  | 'fees_claimed' | 'already_paid_to_client' | 'paid_to_third_party' | 'never_received' | 'other';
export interface LedgerLine {
  id: string;
  amountCents: number;          // what the complainant claims for this line
  status: LineStatus;
  /**
   * admitted: absent (full amount) or exactly amountCents.
   * partly_admitted: more than 0 and less than amountCents.
   * disputed, claimed, unanswered: absent or 0.
   */
  admittedCents?: number;
  notAdmittedReason?: NotAdmittedReason;
}
export interface LedgerTotals {
  claimedCents: number; admittedCents: number; disputedCents: number;
  unansweredCents: number; totalCents: number;
}

export type RuleCode =
  | 'R02_OFFICER_REQUIRED' | 'R02_REASON_REQUIRED'
  | 'R05_CAPPED' | 'R05_NO_LOSS_SHOWN' | 'R17_CONSIDER_OTHER_ROUTES'
  | 'R07_CIVIL_SUIT_BAR' | 'R07_NOT_SURRENDER_MATTER' | 'R07_NOTHING_UNDISPUTED'
  | 'R14_OUT_OF_SCOPE_RESPONDENT'
  | 'R15_NOT_ON_ROLL' | 'R15_NO_CURRENT_PC' | 'R15_VERIFICATION_PENDING'
  | 'R23_COSTS_SUIT';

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
