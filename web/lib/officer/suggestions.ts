// The suggestions the officer reviews on a case. A discarded answer is kept for the audit (record.ts) but is not
// offered for review: the officer would have nothing to accept.
import type { Rest } from '../advocate-link/rest';
import { RouteSuggestionSchema } from '../mandate/schema';
import { ROUTE_ALLOWED_FROM, ROUTES } from '../rules/constants';

export function visibleSuggestions<T extends { output: unknown }>(list: readonly T[]): T[] {
  return list.filter((s) => (s.output as { status?: unknown } | null)?.status !== 'discarded');
}

/** The newest suggestion that is offered for review, or null. Older ones stay on the record, not on the page. */
export function latestVisible<T extends { output: unknown; createdAt: string }>(list: readonly T[]): T | null {
  let newest: T | null = null;
  let newestAt = Number.NEGATIVE_INFINITY;
  for (const suggestion of visibleSuggestions(list)) {
    const at = Date.parse(suggestion.createdAt);
    // Of two with the same time the first wins: the list comes newest first.
    if (newest === null || at > newestAt) {
      newest = suggestion;
      newestAt = Number.isNaN(at) ? Number.NEGATIVE_INFINITY : at;
    }
  }
  return newest;
}

/**
 * The route a suggestion proposes, when it is one of the routes the officer can choose. A stored answer that does not
 * have one (a row the panel cannot read) returns null: the panel shows it as unreadable and offers no accept or override.
 */
export function readableRoute(output: unknown, routes: readonly string[]): string | null {
  const route = (output as { route?: unknown } | null)?.route;
  return typeof route === 'string' && routes.includes(route) ? route : null;
}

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

/** Whether any route can be chosen from this status (R02, ROUTE_ALLOWED_FROM). With none, a route suggestion has nothing to act on. */
export function canChooseRoute(status: string): boolean {
  return ROUTES.some((route) => (ROUTE_ALLOWED_FROM[route] as readonly string[]).includes(status));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The case's status, or null when it cannot be read (then nothing is held back on its account). */
export async function caseStatusOf(rest: Rest, caseId: string): Promise<string | null> {
  if (!UUID.test(caseId)) return null;
  try {
    const [row] = await rest.select('cases', `select=status&id=eq.${caseId}&limit=1`);
    return typeof row?.status === 'string' ? row.status : null;
  } catch {
    return null;
  }
}
