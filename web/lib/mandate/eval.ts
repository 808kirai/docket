// The mandate eval: runs the assistant over a labelled set and reports how often the route is right.
// The labels in eval/data/mandate-dev.jsonl are drafted by the model and are NOT checked by a person, so
// every number this prints is UNVERIFIED until the labels are checked.
import type { Chunk } from './corpus';
import type { LlmDeps } from '../llm';
import type { RespondentInput, Route } from '../rules/types';
import { suggestMandate, type MandateResult, type SuggestOptions } from './suggest';

export interface DevItem {
  id: string;
  split: string;
  lang: string;
  text: string;
  respondent: RespondentInput;
  allegesForgeryOrFraud: boolean;
  /** null: both options are the answer (R20 with no rule route). */
  suggestedRoute: Route | null;
  reviewed_by: string | null;
}

const ROUTE_SET = new Set<string>(['53_4_a', '53_4_b', '53_4_cd', '53_4_e', '53_5_ihadr', 'out_of_scope_other_body', 'redirect_not_advocate']);

export function parseDevSet(jsonl: string): DevItem[] {
  return jsonl.split('\n').filter((line) => line.trim().length > 0).map((line, index) => {
    const row = JSON.parse(line) as Partial<DevItem>;
    const where = `line ${index + 1}`;
    if (typeof row.id !== 'string' || typeof row.text !== 'string' || typeof row.respondent !== 'object' || row.respondent === null) {
      throw new Error(`${where}: needs id, text and respondent`);
    }
    if (row.suggestedRoute !== null && (typeof row.suggestedRoute !== 'string' || !ROUTE_SET.has(row.suggestedRoute))) {
      throw new Error(`${where}: suggestedRoute must be a route or null`);
    }
    return row as DevItem;
  });
}

export interface EvalOutcome {
  item: DevItem;
  result: MandateResult;
}

export interface EvalScore {
  items: number;
  correct: number;
  accuracy: number | null;
  byStatus: Record<string, number>;
  /** Always true: the labels are not checked by a person. */
  unverified: true;
}

/** The predicted route: a rule's route, or the model's suggested route. Both-options predicts "no route". */
export function predicted(result: MandateResult): Route | null | 'none' {
  if (result.status === 'rule' || result.status === 'suggested') return result.route;
  if (result.status === 'both_options') return null;
  return 'none';
}

export function scoreMandate(outcomes: EvalOutcome[]): EvalScore {
  const byStatus: Record<string, number> = {};
  let correct = 0;
  for (const { item, result } of outcomes) {
    byStatus[result.status] = (byStatus[result.status] ?? 0) + 1;
    if (predicted(result) === item.suggestedRoute) correct++;
  }
  return {
    items: outcomes.length,
    correct,
    accuracy: outcomes.length === 0 ? null : correct / outcomes.length,
    byStatus,
    unverified: true,
  };
}

export async function runMandateEval(items: DevItem[], corpus: readonly Chunk[], llm: LlmDeps, onDiscard?: SuggestOptions["onDiscard"]): Promise<EvalOutcome[]> {
  const outcomes: EvalOutcome[] = [];
  for (const item of items) {
    const result = await suggestMandate({
      scope: `eval:${item.id}`,
      complaint: item.text,
      corpus,
      respondent: item.respondent,
      allegesForgeryOrFraud: item.allegesForgeryOrFraud,
    }, { llm, onDiscard });
    outcomes.push({ item, result });
  }
  return outcomes;
}
