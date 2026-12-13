// The queue search box and the two queue routes. The page component imports through the "@/" alias, which the unit
// tests do not resolve, so the wiring is read as text, like the other wiring pins. The parsing and matching are tested
// in lib/officer/queue-search.test.ts, and the page itself in the e2e check.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the search box on the queue', () => {
  const pages = read('./officer-pages.tsx');

  it('is a plain GET form that sends the text as q, limited to the search length', () => {
    expect(pages).toContain('<form method="get" role="search"');
    expect(pages).toContain('<input name="q" type="search"');
    expect(pages).toContain('maxLength={SEARCH_MAX}');
  });

  it('shows the no-match line, the hint for an invalid search, and the way back to all cases', () => {
    expect(pages).toContain('search?.none ? k(lang, "officer.queue.search.none")');
    expect(pages).toContain('search.state === "invalid" ? <p className="mt-3 text-sm">{k(lang, "officer.queue.search.hint")}');
    expect(pages).toContain('`${base(lang)}/queue`');
  });

  it('the search box is only shown when the page passes a search, so the other queue users are unchanged', () => {
    expect(pages).toContain('{search ? <QueueSearchForm lang={lang} search={search} /> : null}');
  });
});

describe('the two queue routes pass the search to the page', () => {
  it.each([
    ['en', '../app/(en)/staff/queue/page.tsx'],
    ['sw', '../app/(sw)/sw/staff/queue/page.tsx'],
  ])('%s reads q, filters the open cases, and passes the search', (lang, path) => {
    const page = read(path);
    expect(page).toContain('q?: string');
    expect(page).toContain('queueSearchView(await listQueue(await officerRest()), query.q)');
    expect(page).toContain(`lang="${lang}" rows={view.rows}`);
    expect(page).toContain('search={view.search}');
  });
});

describe('the queue search strings exist in both languages, with the Kiswahili using nambari', () => {
  const keys = [
    'officer.queue.search.label',
    'officer.queue.search.button',
    'officer.queue.search.none',
    'officer.queue.search.hint',
    'officer.queue.search.clear',
  ];
  const en = JSON.parse(read('../lib/i18n/en.json')) as Record<string, string>;
  const sw = JSON.parse(read('../lib/i18n/sw.json')) as Record<string, string>;

  it.each(keys)('%s is in English and Kiswahili', (key) => {
    expect(en[key]).toBeTruthy();
    expect(sw[key]).toBeTruthy();
  });

  it('the Kiswahili no-match line says nambari, not namba', () => {
    expect(sw['officer.queue.search.none']).toBe('Hakuna kesi yenye nambari hiyo.');
  });
});
