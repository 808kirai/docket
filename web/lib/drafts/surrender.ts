// The s.53(6B) surrender draft (R07). The amount is the admitted total of the claim lines (ledger
// layer 2) and nothing else. Refused when a civil suit is filed, when the matter is not a surrender of
// funds or property, or when nothing is undisputed. No cap applies (R05 does not reach 6B).
import { surrenderOrder, type SurrenderLine } from '../ledger/orders';
import type { LineRow } from '../ledger/types';
import type { RuleCode, SurrenderInput } from '../rules/types';

export type SurrenderDraftPlan =
  | { ok: true; amountCents: number; lines: SurrenderLine[] }
  | { ok: false; amountCents: number; errors: RuleCode[] };

export function planSurrenderDraft(input: { matter: SurrenderInput['matter']; civilSuitFiled: boolean; lines: LineRow[] }): SurrenderDraftPlan {
  const result = surrenderOrder(input);
  if (!result.allowed) return { ok: false, amountCents: result.amountCents, errors: result.reasons };
  return { ok: true, amountCents: result.amountCents, lines: result.lines };
}
