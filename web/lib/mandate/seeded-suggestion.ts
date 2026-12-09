// The made-up suggestion the dashboard seed stores (db/seed/dashboard.ts): the shape storeSuggestion writes
// (record.ts), with one citation quoted word for word from the fixture corpus. It lives here, not in the seed, so the
// test that parses it with the schema (RouteSuggestionSchema, which needs zod) runs in the web package.
import type { Route } from '../rules/types';
import { chunkText } from './corpus';
import { FIXTURE_SOURCES } from './fixture-corpus';

/** A sentence of the fixture corpus (fixture-corpus.ts), quoted verbatim. */
export const SEEDED_QUOTE = 'The Commission may receive and consider a complaint by any person about an advocate.';

/** The chunk that holds the quote, by its corpus id ("<source>#<paragraph>", see chunkText). */
export function seededChunkId(): string {
  const chunk = FIXTURE_SOURCES.flatMap((source) => chunkText(source)).find((c) => c.text.includes(SEEDED_QUOTE));
  if (!chunk) throw new Error('the seeded quote is not in the fixture corpus');
  return chunk.id;
}

/**
 * The output a seeded suggestion stores, so the case panel reads it as a route suggestion. Made-up text, one citation.
 */
export function seededSuggestionOutput(route: Route): Record<string, unknown> {
  return {
    status: 'suggested',
    route,
    suggestion: {
      route,
      citations: [{ chunkId: seededChunkId(), quote: SEEDED_QUOTE }],
      reasons: ['A suggestion made up for the demo record.'],
      missingFacts: [],
      confidence: 'medium',
    },
    redactedOutput: '[redacted]',
  };
}
