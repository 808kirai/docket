// The AI panel. An officer accepts, edits or overrides a suggestion; the decision is written to
// review_decisions and nothing else. This file does not change a case's status: it has no call that
// does, and a test reads this file to make sure it never names one (AI never changes status).
import { MIN_REASON_LENGTH, ROUTES_NEEDING_REASON } from '../rules/constants';

export type ReviewAction = 'accept' | 'edit' | 'override';

export interface SuggestionView {
  id: string;
  /** The route the model suggested, when the suggestion is a route. */
  route?: string | null;
}

export interface ReviewInput {
  suggestion: SuggestionView;
  action: ReviewAction;
  officerId: string | null;
  reason: string;
  finalValue?: unknown;
}

export interface ReviewRow {
  suggestion_id: string;
  officer_id: string;
  action: ReviewAction;
  reason: string | null;
  final_value: unknown;
}

export type ReviewPlan = { ok: true; row: ReviewRow } | { ok: false; errors: string[] };

export function prepareReview(input: ReviewInput): ReviewPlan {
  const errors: string[] = [];
  if (!input.officerId) errors.push('officer_required');
  const reason = input.reason.trim();
  if (input.action === 'override') {
    if (reason.length === 0) errors.push('override_reason_required');
    const route = input.suggestion.route ?? null;
    if (route && (ROUTES_NEEDING_REASON as readonly string[]).includes(route) && reason.length < MIN_REASON_LENGTH) {
      errors.push('reason_too_short');
    }
  }
  if (input.action === 'edit' && input.finalValue === undefined) errors.push('edited_value_required');
  if (errors.length > 0 || !input.officerId) return { ok: false, errors };
  return {
    ok: true,
    row: {
      suggestion_id: input.suggestion.id,
      officer_id: input.officerId,
      action: input.action,
      reason: reason.length > 0 ? reason : null,
      final_value: input.action === 'edit' ? input.finalValue : null,
    },
  };
}
