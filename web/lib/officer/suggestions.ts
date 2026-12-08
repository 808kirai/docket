// The suggestions the officer reviews on a case. A discarded answer is kept for the audit (record.ts) but is not
// offered for review: the officer would have nothing to accept.
export function visibleSuggestions<T extends { output: unknown }>(list: readonly T[]): T[] {
  return list.filter((s) => (s.output as { status?: unknown } | null)?.status !== 'discarded');
}
