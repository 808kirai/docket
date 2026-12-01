// What the ledger gives the draft orders.
//
// s.53(6B) surrender: the amount is the admitted total of the CLAIM LINES (layer 2). The money
// trail (layer 1) is not an input here, by type and in fact: a row without a status is refused.
// s.53(6) compensation: the cap and its rules are checkCompensation's; nothing is added.
// No arithmetic on money happens in this file, and no rule is decided here: lib/rules decides.
import { checkCompensation, checkSurrenderOrder, ledgerTotals } from '../rules';
import type { CompensationInput, CompensationResult, RuleCode, SurrenderInput } from '../rules/types';
import { assertOneCase, toRuleLine } from './rows';
import type { LineRow } from './types';

/** A claim line that goes into the order, with the part admitted and where the claim came from. */
export interface SurrenderLine {
  id: string;
  description: string;
  admittedCents: number;
  sourceRef: string;
}

export interface SurrenderOrderResult {
  /** False means no 6B draft may be made; `reasons` says why (rule codes, in rule order). */
  allowed: boolean;
  /** The admitted total of the claim lines. Set even when `allowed` is false. */
  amountCents: number;
  reasons: RuleCode[];
  /** The lines that make up `amountCents`: those with something admitted. */
  lines: SurrenderLine[];
}

/**
 * The s.53(6B) surrender order for one case. Takes claim lines only; the money trail does not
 * come in. Throws RangeError for an invalid amount, a line whose answer does not fit its status,
 * lines from more than one case, or a row that is not a claim line.
 */
export function surrenderOrder(input: {
  matter: SurrenderInput['matter'];
  civilSuitFiled: boolean;
  lines: LineRow[];
}): SurrenderOrderResult {
  assertOneCase(input.lines);
  const pairs = input.lines.map((row) => ({ row, line: toRuleLine(row) }));
  const result = checkSurrenderOrder({
    matter: input.matter,
    civilSuitFiled: input.civilSuitFiled,
    lines: pairs.map((p) => p.line),
  });
  return {
    allowed: result.allowed,
    amountCents: result.amountCents,
    reasons: result.reasons,
    lines: pairs.flatMap(({ row, line }) => {
      const admittedCents = ledgerTotals([line]).admittedCents;
      return admittedCents > 0
        ? [{ id: row.id, description: row.description, admittedCents, sourceRef: row.source_ref }]
        : [];
    }),
  };
}

/** The s.53(6) compensation that may be awarded, with the cap per complaint. Same as checkCompensation. */
export function compensationOrder(input: CompensationInput): CompensationResult {
  return checkCompensation(input);
}
