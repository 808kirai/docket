// What the assistant said besides the route, read from a stored suggestion. It is its own file because it needs the answer
// schema (zod), which the files the database tests import (suggestions.ts) must not pull in.
import { RouteSuggestionSchema } from '../mandate/schema';

export interface SuggestionDetail {
  reasons: string[];
  missingFacts: string[];
  citations: { chunkId: string; quote: string }[];
  confidence: 'low' | 'medium' | 'high';
}

/**
 * What the assistant said besides the route: its reasons, the text it quotes, the facts it says are missing. Read from
 * the stored redacted answer (output.redactedOutput), so names show as placeholders such as [PERSON_1]. The restored
 * copy in output.suggestion is never read. Null when there is no stored answer to read.
 */
export function suggestionDetail(output: unknown): SuggestionDetail | null {
  const raw = (output as { redactedOutput?: unknown } | null)?.redactedOutput;
  if (typeof raw !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = RouteSuggestionSchema.safeParse(parsed);
  if (!result.success) return null;
  const { reasons, missingFacts, citations, confidence } = result.data;
  return { reasons, missingFacts, citations, confidence };
}
