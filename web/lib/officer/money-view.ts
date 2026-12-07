// Small pure helpers for the money trail screen: how a net figure reads with its sign, and where a source reference
// points on the page. Figures themselves come from ledgerSummary; nothing here adds to them.
import { formatKesCents } from '../advocate-link/money';
import { parseSourceRef } from '../ledger/source';

/** A whole-cent figure as "KSh 1,234.50", with a minus sign in front when it is below zero. */
export function signedKesText(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError('Invalid amount in cents');
  return cents < 0 ? `−KSh ${formatKesCents(-cents)}` : `KSh ${formatKesCents(cents)}`;
}

/** Where a source reference points on the case page: the statement row's anchor, or a fixed "entered by hand". */
export type SourceTarget =
  | { kind: 'statement'; rowNo: number; anchor: string }
  | { kind: 'manual'; by: string }
  | { kind: 'unknown' };

export function sourceTargetOf(ref: string): SourceTarget {
  const parsed = parseSourceRef(ref);
  if (!parsed) return { kind: 'unknown' };
  if (parsed.kind === 'doc') return { kind: 'statement', rowNo: parsed.rowNo, anchor: `statement-row-${parsed.rowNo}` };
  return { kind: 'manual', by: parsed.by };
}
