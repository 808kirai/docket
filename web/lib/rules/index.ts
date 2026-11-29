// Rules engine contract. The bodies are written by the rules-engine work package.
// Implement so that rules.test.ts passes, using only docs/legal-rules.md and constants.ts.
// Do not change any test or constant. If a test seems wrong, stop and name the rule ID.
import type {
  CaseStatus, CompensationInput, CompensationResult, IhadrInput, IhadrSuggestion, LedgerLine,
  LedgerTotals, RespondentInput, RouteDecision, ScreenResult, SurrenderInput, SurrenderResult,
  ValidationResult,
} from './types';

function notImplemented(name: string): never {
  throw new Error(`rules/${name} is not implemented yet (see docs/legal-rules.md)`);
}

/** Throws RangeError unless n is a non-negative safe integer. */
export function assertValidCents(n: number): void {
  return notImplemented(`assertValidCents(${n})`);
}

/** Throws RangeError on any invalid amount, or if any bucket or the total exceeds Number.MAX_SAFE_INTEGER. */
export function ledgerTotals(lines: LedgerLine[]): LedgerTotals {
  return notImplemented(`ledgerTotals(${lines.length} lines)`);
}

/** R07 · uses ledgerTotals, so the same RangeError guard applies. */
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

/** R14 + R15 */
export function screenRespondent(input: RespondentInput): ScreenResult {
  return notImplemented(`screenRespondent(${input.type})`);
}

/** R02 + G1 */
export function validateRouteDecision(decision: RouteDecision): ValidationResult {
  return notImplemented(`validateRouteDecision(${decision.route})`);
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
