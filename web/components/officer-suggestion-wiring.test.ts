// Wiring pins for the suggestion panel in officer-pages.tsx (which uses the "@/" alias and is read as text, like the other
// panel pins): only the newest suggestion is listed, its detail is shown under the route, and the ask form is offered only
// where a route can be chosen.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const panel = readFileSync(new URL('./officer-pages.tsx', import.meta.url), 'utf8');

describe('the suggestion panel', () => {
  it('lists the newest suggestion only, not every row', () => {
    expect(panel).toContain('latestVisible(view.suggestions)');
    expect(panel).not.toContain('visibleSuggestions(view.suggestions).map');
  });

  it('shows the detail, from the redacted answer, under the route and before the review buttons', () => {
    expect(panel).toContain('suggestionDetail(newest.output)');
    const route = panel.indexOf('routeKey(newestRoute)');
    const detail = panel.indexOf('<SuggestionDetailView');
    const accept = panel.indexOf('value="accept"');
    expect(route).toBeGreaterThan(0);
    expect(detail).toBeGreaterThan(route);
    expect(accept).toBeGreaterThan(detail);
  });

  it('offers the ask form only where a route can be chosen, and says why when it does not', () => {
    expect(panel).toContain('{suggestAction && canChooseRoute(view.status) ? (');
    expect(panel).toContain('{suggestAction && !canChooseRoute(view.status) ? <p className="mt-4 text-sm">{k(lang, "officer.ai.not_offered")}</p> : null}');
  });

  it('keeps the "could not load" line for the suggestions outside the ask form, so hiding the form cannot hide it', () => {
    const line = panel.indexOf('section="suggestions"');
    const formStart = panel.indexOf('<form action={suggestAction}');
    const formEnd = panel.indexOf('</form>', formStart);
    expect(line).toBeGreaterThan(formEnd);
  });
});
