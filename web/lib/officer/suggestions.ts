// The suggestions the officer reviews on a case. A discarded answer is kept for the audit (record.ts) but is not
// offered for review: the officer would have nothing to accept.
export function visibleSuggestions<T extends { output: unknown }>(list: readonly T[]): T[] {
  return list.filter((s) => (s.output as { status?: unknown } | null)?.status !== 'discarded');
}

/**
 * The route a suggestion proposes, when it is one of the routes the officer can choose. A stored answer that does not
 * have one (a row the panel cannot read) returns null: the panel shows it as unreadable and offers no accept or override.
 */
export function readableRoute(output: unknown, routes: readonly string[]): string | null {
  const route = (output as { route?: unknown } | null)?.route;
  return typeof route === 'string' && routes.includes(route) ? route : null;
}
