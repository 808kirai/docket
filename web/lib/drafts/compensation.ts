// The s.53(6) compensation draft (R05, R17). The cap is per complaint: the earlier approved compensation
// drafts count (alreadyAwardedCents), and the database checks the same cap again at approval (0014).
// "Loss this award covers" is required: an empty value is refused, and the loss shown is what it says.
import { compensationOrder } from '../ledger/orders';
import type { RuleCode } from '../rules/types';

export interface CompensationDraftInput {
  requestedCents: number;
  lossCovers: string;
  alreadyAwardedCents: number;
}

export type CompensationDraftPlan =
  | { ok: true; amountCents: number; capped: boolean; lossCovers: string }
  | { ok: false; errors: (RuleCode | 'loss_covers_required')[] };

export function planCompensationDraft(input: CompensationDraftInput): CompensationDraftPlan {
  const lossCovers = input.lossCovers.trim();
  if (lossCovers.length === 0) return { ok: false, errors: ['loss_covers_required'] };
  const result = compensationOrder({
    requestedCents: input.requestedCents,
    lossShown: true,
    alreadyAwardedCents: input.alreadyAwardedCents,
  });
  // Capped is not a refusal: the award is reduced to the room left. Only nothing awardable is refused.
  if (result.awardableCents === 0) {
    return { ok: false, errors: [...result.reasons] };
  }
  return { ok: true, amountCents: result.awardableCents, capped: result.capped, lossCovers };
}
