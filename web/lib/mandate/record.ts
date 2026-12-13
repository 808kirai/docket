// What is stored for a model suggestion, whether or not anyone accepts it (docs/plan.md, ai_suggestions).
// Only the redacted input and the redacted answer are stored: the placeholders stay in place, and the
// restored text never leaves the request. A discarded answer is stored too, so the audit shows it was made.
import type { LlmRecord } from '../llm';
import type { MandateResult } from './suggest';

export interface AiSuggestionRow {
  case_id: string;
  kind: 'route';
  model: string;
  prompt_hash: string;
  redacted_input: string;
  output_json: Record<string, unknown>;
  citations: { chunkId: string }[];
  /** Null: the model gives no number that would be a real confidence. The officer sees the word. */
  confidence: null;
}

/**
 * The model's answer as it gave it, with the placeholders in place, read back from the stored redacted text. The copy
 * with the real names put back (result.suggestion) is for the request only and is never stored. Undefined when there is
 * no stored answer to read.
 */
function redactedAnswer(llm: LlmRecord): unknown {
  if (llm.redactedOutput === null) return undefined;
  try {
    return JSON.parse(llm.redactedOutput);
  } catch {
    return undefined;
  }
}

export function suggestionRow(caseId: string, result: MandateResult): AiSuggestionRow | null {
  if (result.status !== 'suggested' && result.status !== 'discarded') return null;
  const { llm } = result;
  const answer = redactedAnswer(llm);
  const output = result.status === 'suggested'
    ? { status: 'suggested', route: result.route, ...(answer === undefined ? {} : { suggestion: answer }) }
    : { status: 'discarded', reason: result.reason };
  return {
    case_id: caseId,
    kind: 'route',
    model: llm.model ?? 'none',
    prompt_hash: llm.promptHash,
    redacted_input: llm.redactedInput,
    output_json: { ...output, redactedOutput: llm.redactedOutput },
    citations: result.chunkIds.map((chunkId) => ({ chunkId })),
    confidence: null,
  };
}

/** Stores the suggestion in ai_suggestions through the server's REST client. Returns false when nothing is stored. */
export async function storeSuggestion(rest: { insert(table: string, row: Record<string, unknown>): Promise<void> }, caseId: string, result: MandateResult): Promise<boolean> {
  const row = suggestionRow(caseId, result);
  if (!row) return false;
  await rest.insert('ai_suggestions', { ...row });
  return true;
}
