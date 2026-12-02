// Rules engine (WP20). Implements docs/legal-rules.md using only constants.ts and types.ts.
// Pure functions only: no database, no network, no Date.now() (time is passed in).
// Money is integer cents; any invalid or unsafe amount throws RangeError.
// Reason, error and flag codes are listed in rule-number order, and within one rule in the
// order RuleCode declares them (types.ts); the golden scenarios compare them exactly.
import {
  COMPENSATION_CAP_CENTS,
  FEE_NOTE_DAYS,
  JUDICIARY_REDIRECTS,
  MIN_REASON_LENGTH,
  NAIROBI_UTC_OFFSET_HOURS,
  NOT_ADVOCATE_REDIRECTS,
  ROUTE_ALLOWED_FROM,
  ROUTE_TARGET_STATUS,
  ROUTES,
  ROUTES_NEEDING_REASON,
  SATURDAY_IS_EXCLUDED,
  STATE_COUNSEL_REDIRECTS,
  TRANSITIONS,
} from './constants';
import type {
  CaseStatus, CompensationInput, CompensationResult, FlowDirection, IhadrInput, IhadrSuggestion,
  LedgerLine, LedgerTotals, MoneyMovement, RespondentInput, Route, RouteDecision, RuleCode,
  ScreenResult, SurrenderInput, SurrenderResult, ValidationResult,
} from './types';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

// ---------- money ----------

/** Throws RangeError unless n is a non-negative safe integer. */
export function assertValidCents(n: number): void {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new RangeError(`Invalid amount in cents: ${n}`);
  }
}

/** Adds two amounts in cents, refusing any result outside the safe integer range. */
function addCents(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError('Total is outside the safe integer range');
  return sum;
}

/** The part of a line the advocate admits, after checking admittedCents fits the status (R07). */
function admittedPartOf(line: LedgerLine): number {
  const { amountCents, status, admittedCents } = line;
  assertValidCents(amountCents);
  if (admittedCents !== undefined) assertValidCents(admittedCents);

  switch (status) {
    case 'admitted':
      if (admittedCents !== undefined && admittedCents !== amountCents) {
        throw new RangeError(`Line ${line.id}: an admitted line admits its whole amount`);
      }
      return amountCents;
    case 'partly_admitted':
      if (admittedCents === undefined || admittedCents <= 0 || admittedCents >= amountCents) {
        throw new RangeError(`Line ${line.id}: a partly admitted line admits more than 0 and less than its amount`);
      }
      return admittedCents;
    case 'claimed':
    case 'disputed':
    case 'unanswered':
      if (admittedCents !== undefined && admittedCents !== 0) {
        throw new RangeError(`Line ${line.id}: a ${status} line admits nothing`);
      }
      return 0;
    default:
      throw new RangeError(`Line ${line.id}: unknown status ${String(status)}`);
  }
}

/**
 * Throws RangeError on any invalid amount, on an admittedCents that doesn't fit the line's status
 * (see LedgerLine), or if any bucket or the total exceeds Number.MAX_SAFE_INTEGER.
 * admittedCents = admitted parts; disputedCents = the parts not admitted on disputed and
 * partly_admitted lines; claimed and unanswered lines count whole in their own buckets.
 */
export function ledgerTotals(lines: LedgerLine[]): LedgerTotals {
  const totals: LedgerTotals = {
    claimedCents: 0, admittedCents: 0, disputedCents: 0, unansweredCents: 0, totalCents: 0,
  };
  for (const line of lines) {
    const admitted = admittedPartOf(line);
    const rest = line.amountCents - admitted;
    totals.admittedCents = addCents(totals.admittedCents, admitted);
    if (line.status === 'claimed') totals.claimedCents = addCents(totals.claimedCents, rest);
    else if (line.status === 'unanswered') totals.unansweredCents = addCents(totals.unansweredCents, rest);
    else totals.disputedCents = addCents(totals.disputedCents, rest);
    totals.totalCents = addCents(totals.totalCents, line.amountCents);
  }
  return totals;
}

const INTO_ADVOCATE: Record<FlowDirection, boolean> = {
  client_to_advocate: true,
  third_party_to_advocate: true,
  advocate_to_client: false,
  advocate_to_third_party: false,
};

/** Fix 1 · Money in minus money out. Can be negative. Throws RangeError on zero, invalid or unsafe amounts. */
export function netHeldCents(moves: MoneyMovement[]): number {
  let held = 0;
  for (const move of moves) {
    if (!Number.isSafeInteger(move.amountCents) || move.amountCents <= 0) {
      throw new RangeError(`Movement ${move.id}: amount must be a positive whole number of cents`);
    }
    if (!(move.direction in INTO_ADVOCATE)) {
      throw new RangeError(`Movement ${move.id}: unknown direction ${String(move.direction)}`);
    }
    held += INTO_ADVOCATE[move.direction] ? move.amountCents : -move.amountCents;
    if (!Number.isSafeInteger(held)) throw new RangeError('Money held is outside the safe integer range');
  }
  return held;
}

/** R07 · amount = sum of admitted parts. Uses ledgerTotals, so the same RangeError guard applies. */
export function checkSurrenderOrder(input: SurrenderInput): SurrenderResult {
  const amountCents = ledgerTotals(input.lines).admittedCents;
  const reasons: RuleCode[] = [];
  if (input.civilSuitFiled) reasons.push('R07_CIVIL_SUIT_BAR');
  if (input.matter !== 'surrender_of_funds_or_property') reasons.push('R07_NOT_SURRENDER_MATTER');
  if (amountCents === 0) reasons.push('R07_NOTHING_UNDISPUTED');
  return { allowed: reasons.length === 0, amountCents, reasons };
}

export interface CostsSuitInput {
  /** The Help Form's question 11(i): has the advocate sued for unpaid costs? */
  advocateSuedForCosts: 'yes' | 'no' | 'unknown';
  /** The date the proceedings started, 'YYYY-MM-DD', if the form gives one. */
  proceedingsStartedOn?: string | null;
}
export interface CostsSuitResult { flags: RuleCode[]; startedOn: string | null }

/** R23 · the complaint is still received. A "yes" is recorded with its start date and flagged for
 *  the officer; "unknown" and "no" are recorded with no flag. Nothing is rejected here. */
export function costsSuitFlag(input: CostsSuitInput): CostsSuitResult {
  const { advocateSuedForCosts, proceedingsStartedOn = null } = input;
  if (advocateSuedForCosts !== 'yes' && advocateSuedForCosts !== 'no' && advocateSuedForCosts !== 'unknown') {
    throw new RangeError('advocateSuedForCosts must be yes, no or unknown');
  }
  if (proceedingsStartedOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(proceedingsStartedOn)) {
    throw new RangeError('proceedingsStartedOn must be YYYY-MM-DD');
  }
  if (advocateSuedForCosts !== 'yes') return { flags: [], startedOn: null };
  return { flags: ['R23_COSTS_SUIT'], startedOn: proceedingsStartedOn };
}

/** R05 + R17 · cap applies per complaint: awardable = min(requested, cap - alreadyAwardedCents), never below 0. */
export function checkCompensation(input: CompensationInput): CompensationResult {
  const { requestedCents, lossShown, alreadyAwardedCents = 0 } = input;
  assertValidCents(requestedCents);
  assertValidCents(alreadyAwardedCents);
  if (!lossShown) return { awardableCents: 0, capped: false, reasons: ['R05_NO_LOSS_SHOWN'] };

  const roomLeft = Math.max(0, COMPENSATION_CAP_CENTS - alreadyAwardedCents);
  if (requestedCents > roomLeft) {
    return { awardableCents: roomLeft, capped: true, reasons: ['R05_CAPPED', 'R17_CONSIDER_OTHER_ROUTES'] };
  }
  return { awardableCents: requestedCents, capped: false, reasons: [] };
}

// ---------- dates and deadlines ----------

/** Milliseconds at 00:00 UTC on a 'YYYY-MM-DD' date. Throws RangeError on anything else. */
function dayStartUtc(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new RangeError(`Not a YYYY-MM-DD date: ${isoDate}`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = Date.UTC(year, month - 1, day);
  if (new Date(ms).toISOString().slice(0, 10) !== isoDate) {
    throw new RangeError(`No such date: ${isoDate}`);
  }
  return ms;
}

const toIsoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Cap. 2 s.57(b): Sundays, public holidays, and Saturdays while SATURDAY_IS_EXCLUDED. */
function isExcludedDay(ms: number, holidays: ReadonlySet<string>): boolean {
  const weekday = new Date(ms).getUTCDay(); // 0 = Sunday, 6 = Saturday
  return weekday === 0 || (SATURDAY_IS_EXCLUDED && weekday === 6) || holidays.has(toIsoDate(ms));
}

/** R09 · dates are 'YYYY-MM-DD' in Africa/Nairobi; holidays passed in, never hard-coded. */
export function feeNoteDeadline(orderDate: string, holidays: readonly string[]): string {
  const excluded = new Set(holidays);
  // Cap. 2 s.57(a): the order day is not counted, so the period ends FEE_NOTE_DAYS days later.
  let deadline = dayStartUtc(orderDate) + FEE_NOTE_DAYS * DAY_MS;
  // Cap. 2 s.57(b): a period ending on an excluded day runs to the next day that isn't one.
  while (isExcludedDay(deadline, excluded)) deadline += DAY_MS;
  return toIsoDate(deadline);
}

/**
 * R03 · the last day to answer: `workingDays` working days after the notice is served.
 * Dates are 'YYYY-MM-DD' in Africa/Nairobi. The service day doesn't count; Saturdays, Sundays
 * and public holidays are skipped. Holidays are passed in, never hard-coded.
 */
export function answerDeadline(servedOn: string, workingDays: number, holidays: readonly string[]): string {
  if (!Number.isSafeInteger(workingDays) || workingDays < 1) {
    throw new RangeError(`Working days must be a whole number of at least 1: ${workingDays}`);
  }
  const skip = new Set(holidays);
  let day = dayStartUtc(servedOn);
  let counted = 0;
  while (counted < workingDays) {
    day += DAY_MS;
    const weekday = new Date(day).getUTCDay(); // 0 = Sunday, 6 = Saturday
    if (weekday !== 0 && weekday !== 6 && !skip.has(toIsoDate(day))) counted += 1;
  }
  return toIsoDate(day);
}

/** Fix 4 · the instant a deadline expires, as an ISO UTC string. lastDay is 'YYYY-MM-DD' (Nairobi). */
export function deadlineExpiresAt(lastDay: string): string {
  // 00:00 in Nairobi on the day after lastDay. Kenya is UTC+3 all year.
  const expiry = dayStartUtc(lastDay) + DAY_MS - NAIROBI_UTC_OFFSET_HOURS * HOUR_MS;
  return new Date(expiry).toISOString();
}

/** Fix 4 · true from the expiry instant onwards. nowUtc is an ISO string (demo clock already applied). */
export function isOverdue(nowUtc: string, lastDay: string): boolean {
  const now = Date.parse(nowUtc);
  if (Number.isNaN(now)) throw new RangeError(`Not an ISO date-time: ${nowUtc}`);
  return now >= Date.parse(deadlineExpiresAt(lastDay));
}

// ---------- respondents and routes ----------

/**
 * R15: is the practising certificate current? The officer's explicit answer comes first. Without one,
 * a register status of "inactive" means it is not current; any other status leaves it unchecked (null).
 * For an advocate on the Roll only.
 */
export function practisingCertificateCurrent(
  registerStatus: 'active' | 'inactive' | 'unknown',
  officerAnswer: boolean | null,
): boolean | null {
  if (officerAnswer !== null) return officerAnswer;
  return registerStatus === 'inactive' ? false : null;
}

/** R14 + R15 */
export function screenRespondent(input: RespondentInput): ScreenResult {
  const redirect = (redirectTo: readonly string[], flags: RuleCode[]): ScreenResult => ({
    outcome: 'suggest_redirect', redirectTo: [...redirectTo], flags, requiresOfficerConfirmation: true,
  });
  const inScope = (flags: RuleCode[]): ScreenResult => ({
    outcome: 'in_scope', redirectTo: [], flags, requiresOfficerConfirmation: false,
  });

  switch (input.type) {
    case 'judge':
    case 'magistrate':
    case 'court_staff':
      return redirect(JUDICIARY_REDIRECTS, ['R14_OUT_OF_SCOPE_RESPONDENT']);
    case 'state_counsel':
      return redirect(STATE_COUNSEL_REDIRECTS, ['R14_OUT_OF_SCOPE_RESPONDENT']);
    case 'firm':
    case 'firm_employee':
      // s.53(4) covers firms and their members or employees, on the Roll or not.
      return inScope([]);
    case 'advocate':
      if (input.onRoll === null) {
        return { outcome: 'officer_review', redirectTo: [], flags: ['R15_VERIFICATION_PENDING'], requiresOfficerConfirmation: true };
      }
      if (input.onRoll) {
        if (input.practisingCertificateCurrent === false) return inScope(['R15_NO_CURRENT_PC']);
        if (input.practisingCertificateCurrent === null) return inScope(['R15_VERIFICATION_PENDING']);
        return inScope([]);
      }
      if (input.linkedToFirm) return inScope(['R15_NOT_ON_ROLL']);
      return redirect(NOT_ADVOCATE_REDIRECTS, ['R15_NOT_ON_ROLL']);
    default:
      throw new RangeError(`Unknown respondent type: ${String((input as RespondentInput).type)}`);
  }
}

/** R02 + G1 */
export function validateRouteDecision(decision: RouteDecision): ValidationResult {
  const { route, actor, reason } = decision;
  if (!(ROUTES as readonly string[]).includes(route)) throw new RangeError(`Unknown route: ${route}`);
  const errors: RuleCode[] = [];
  if (actor.type !== 'officer' || actor.id === null || actor.id.trim() === '') {
    errors.push('R02_OFFICER_REQUIRED');
  }
  if ((ROUTES_NEEDING_REASON as readonly string[]).includes(route) && reason.trim().length < MIN_REASON_LENGTH) {
    errors.push('R02_REASON_REQUIRED');
  }
  return { valid: errors.length === 0, errors };
}

/** R02 + R21 · the status a route leads to. Throws RangeError if the route can't be chosen from `from`. */
export function statusForRoute(route: Route, from: CaseStatus): CaseStatus {
  const allowedFrom = ROUTE_ALLOWED_FROM[route];
  if (!allowedFrom) throw new RangeError(`Unknown route: ${route}`);
  if (!allowedFrom.includes(from)) {
    throw new RangeError(`Route ${route} can't be chosen while the case is ${from}`);
  }
  return ROUTE_TARGET_STATUS[route];
}

/** R04 · heuristic only */
export function suggestIhadr(input: IhadrInput): IhadrSuggestion {
  assertValidCents(input.admittedCents);
  if (!Number.isSafeInteger(input.priorComplaintsAgainstAdvocate) || input.priorComplaintsAgainstAdvocate < 0) {
    throw new RangeError(`Invalid count of prior complaints: ${input.priorComplaintsAgainstAdvocate}`);
  }
  const suggest =
    !input.allegesDishonesty && input.admittedCents > 0 && input.priorComplaintsAgainstAdvocate === 0;
  return { suggest, basis: 'app_heuristic', decidedBy: 'officer' };
}

/** R16 · true means "worth checking": the account name has no whole word client, clients or trust. */
export function clientAccountHint(accountName: string): boolean {
  return !/\b(client|clients|trust)\b/i.test(accountName);
}

/** R21 */
export function isAllowedTransition(from: CaseStatus, to: CaseStatus): boolean {
  return (TRANSITIONS[from] ?? []).includes(to);
}
