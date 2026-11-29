// Rules engine contract. The bodies are written by the rules-engine work package.
// Implement so that rules.test.ts passes, using only docs/legal-rules.md and constants.ts.
// Do not change any test or constant. If a test seems wrong, stop and name the rule ID.
// Pure functions only: no database, no network, no Date.now() (time is passed in).
// List reason/error/flag codes in rule-number order; the golden scenarios compare them exactly.
import type {
  CaseStatus, CompensationInput, CompensationResult, IhadrInput, IhadrSuggestion, LedgerLine,
  LedgerTotals, MoneyMovement, RespondentInput, Route, RouteDecision, ScreenResult, SurrenderInput,
  SurrenderResult, ValidationResult,
} from './types';

function notImplemented(name: string): never {
  throw new Error(`rules/${name} is not implemented yet (see docs/legal-rules.md)`);
}

/** Throws RangeError unless n is a non-negative safe integer. */
export function assertValidCents(n: number): void {
  return notImplemented(`assertValidCents(${n})`);
}

/**
 * Throws RangeError on any invalid amount, on an admittedCents that doesn't fit the line's status
 * (see LedgerLine), or if any bucket or the total exceeds Number.MAX_SAFE_INTEGER.
 * admittedCents = admitted parts; disputedCents = the parts not admitted on disputed and
 * partly_admitted lines; claimed and unanswered lines count whole in their own buckets.
 */
export function ledgerTotals(lines: LedgerLine[]): LedgerTotals {
  return notImplemented(`ledgerTotals(${lines.length} lines)`);
}

/** Fix 1 · Money in minus money out. Can be negative. Throws RangeError on zero, invalid or unsafe amounts. */
export function netHeldCents(moves: MoneyMovement[]): number {
  return notImplemented(`netHeldCents(${moves.length} moves)`);
}

/** R07 · amount = sum of admitted parts. Uses ledgerTotals, so the same RangeError guard applies. */
export function checkSurrenderOrder(input: SurrenderInput): SurrenderResult {
  return notImplemented(`checkSurrenderOrder(${input.matter})`);
}

/** R05 + R17 · cap applies per complaint: awardable = min(requested, cap - alreadyAwardedCents), never below 0. */
export function checkCompensation(input: CompensationInput): CompensationResult {
  return notImplemented(`checkCompensation(${input.requestedCents})`);
}

/** R09 · dates are 'YYYY-MM-DD' in Africa/Nairobi; holidays passed in, never hard-coded. */
export function feeNoteDeadline(orderDate: string, holidays: readonly string[]): string {
  return notImplemented(`feeNoteDeadline(${orderDate}, ${holidays.length} holidays)`);
}

/** Fix 4 · the instant a deadline expires, as an ISO UTC string. lastDay is 'YYYY-MM-DD' (Nairobi). */
export function deadlineExpiresAt(lastDay: string): string {
  return notImplemented(`deadlineExpiresAt(${lastDay})`);
}

/** Fix 4 · true from the expiry instant onwards. nowUtc is an ISO string (demo clock already applied). */
export function isOverdue(nowUtc: string, lastDay: string): boolean {
  return notImplemented(`isOverdue(${nowUtc}, ${lastDay})`);
}

/** R14 + R15 */
export function screenRespondent(input: RespondentInput): ScreenResult {
  return notImplemented(`screenRespondent(${input.type})`);
}

/** R02 + G1 */
export function validateRouteDecision(decision: RouteDecision): ValidationResult {
  return notImplemented(`validateRouteDecision(${decision.route})`);
}

/** R02 + R21 · the status a route leads to. Throws RangeError if the route can't be chosen from `from`. */
export function statusForRoute(route: Route, from: CaseStatus): CaseStatus {
  return notImplemented(`statusForRoute(${route}, ${from})`);
}

/** R04 · heuristic only */
export function suggestIhadr(input: IhadrInput): IhadrSuggestion {
  return notImplemented(`suggestIhadr(${input.admittedCents})`);
}

/** R16 */
export function clientAccountHint(accountName: string): boolean {
  return notImplemented(`clientAccountHint(${accountName.length} chars)`);
}

/** R21 */
export function isAllowedTransition(from: CaseStatus, to: CaseStatus): boolean {
  return notImplemented(`isAllowedTransition(${from} -> ${to})`);
}
