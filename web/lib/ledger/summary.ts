// The ledger of one case, put together for the officer's screen and for the orders.
//
// No arithmetic on money happens in this file. Every figure is worked out by lib/rules:
// ledgerTotals for the claim lines (layer 2), netHeldCents for the money trail (layer 1).
// This file picks which rows go to which function, and carries source references alongside.
import { ledgerTotals, netHeldCents } from '../rules';
import type { FlowDirection, MoneyMovement } from '../rules/types';
import { assertOneCase, FLOW_DIRECTIONS, toRuleLine, toRuleMovement } from './rows';
import { parseSourceRef } from './source';
import type { DuplicateSource, LedgerSummary, LineRow, MovementRow } from './types';

/** True if the direction puts money into the advocate's hands. Asks netHeldCents (one cent in the
 *  direction counts for or against the amount held), so the rules module stays the only place that knows. */
function movesIntoAdvocate(direction: FlowDirection): boolean {
  return netHeldCents([{ id: 'probe', amountCents: 1, direction, occurredOn: '2000-01-01', sourceRef: 'probe' }]) > 0;
}

const INTO: ReadonlySet<FlowDirection> = new Set(FLOW_DIRECTIONS.filter(movesIntoAdvocate));

/**
 * Statement rows that more than one movement points at ('doc:<document>#row:<n>'): a possible
 * duplicate, for an officer to look at. It never refuses anything. It looks at movements only:
 * one claim can be split over several ledger lines on purpose, so lines are not checked.
 * 'manual:<who>' sources are not flagged, since every hand-entered movement shares one.
 * The result is in source order, and each entry lists its movements in the order given.
 */
export function duplicateSources(movements: ReadonlyArray<Pick<MoneyMovement, 'id' | 'sourceRef'>>): DuplicateSource[] {
  const byRef = new Map<string, string[]>();
  for (const m of movements) {
    if (parseSourceRef(m.sourceRef)?.kind !== 'doc') continue;
    const ids = byRef.get(m.sourceRef);
    if (ids) ids.push(m.id);
    else byRef.set(m.sourceRef, [m.id]);
  }
  return [...byRef.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([sourceRef, movementIds]) => ({ sourceRef, movementIds }))
    .sort((a, b) => (a.sourceRef < b.sourceRef ? -1 : a.sourceRef > b.sourceRef ? 1 : 0));
}

/**
 * Both layers of one case's ledger. Throws RangeError for an invalid amount, a line whose answer
 * does not fit its status, rows from more than one case, or a total outside the safe integer range.
 */
export function ledgerSummary(movementRows: MovementRow[], lineRows: LineRow[]): LedgerSummary {
  assertOneCase(movementRows);
  assertOneCase(lineRows);
  if (movementRows.length > 0 && lineRows.length > 0 && movementRows[0].case_id !== lineRows[0].case_id) {
    throw new RangeError('Rows from more than one case');
  }

  const movements = movementRows.map(toRuleMovement);
  const lines = lineRows.map(toRuleLine);

  const claim = ledgerTotals(lines);
  return {
    trail: {
      inCents: netHeldCents(movements.filter((m) => INTO.has(m.direction))),
      outCents: Math.abs(netHeldCents(movements.filter((m) => !INTO.has(m.direction)))),
      netHeldCents: netHeldCents(movements),
    },
    claim,
    undisputedCents: claim.admittedCents,
    lines: lineRows.map((row, i) => ({
      id: row.id,
      description: row.description,
      status: row.status,
      sourceRef: row.source_ref,
      totals: ledgerTotals([lines[i]]),
    })),
    movements: movements.map((m) => ({
      id: m.id, direction: m.direction, amountCents: m.amountCents, occurredOn: m.occurredOn, sourceRef: m.sourceRef,
    })),
    possibleDuplicates: duplicateSources(movements),
  };
}
