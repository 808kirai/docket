// The made-up suggestions of the dashboard seed are in the shape the case panel reads (record.ts, officer-pages.tsx):
// a route the panel can read, and a suggestion that parses with the mandate schema. A seeded row that does not parse
// shows on the case page as "could not be read". Every route the panel knows is checked, so each dashboard case's
// route (a subset of these) is covered.
import { describe, expect, it } from 'vitest';
import { readableRoute, visibleSuggestions } from '../officer/suggestions';
import { ROUTES } from '../rules/constants';
import { chunkText } from './corpus';
import { FIXTURE_SOURCES } from './fixture-corpus';
import { RouteSuggestionSchema } from './schema';
import { SEEDED_QUOTE, seededChunkId, seededSuggestionOutput } from './seeded-suggestion';

describe('each seeded suggestion parses with the mandate schema and is read by the case panel', () => {
  it.each(ROUTES.map((route) => [route] as const))('route %s: the suggestion parses, and the panel shows the route', (route) => {
    const output = seededSuggestionOutput(route);
    expect(output.status).toBe('suggested');
    expect(RouteSuggestionSchema.safeParse(output.suggestion).success).toBe(true);
    expect((output.suggestion as { route: string }).route).toBe(route);
    expect(readableRoute(output, ROUTES)).toBe(route);
    expect(visibleSuggestions([{ output }])).toHaveLength(1);
  });

  it('the citation names the chunk that holds the quote, and the quote is in that chunk word for word', () => {
    const output = seededSuggestionOutput('53_4_cd');
    const citation = (output.suggestion as { citations: { chunkId: string; quote: string }[] }).citations[0]!;
    expect(citation.chunkId).toBe(seededChunkId());
    expect(citation.chunkId).toBe('fixture-act#1');
    const chunk = FIXTURE_SOURCES.flatMap((source) => chunkText(source)).find((c) => c.id === citation.chunkId);
    expect(chunk?.text).toContain(citation.quote);
    expect(citation.quote).toBe(SEEDED_QUOTE);
  });
});
