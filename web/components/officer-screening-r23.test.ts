// The officer's screening panel shows the R23 flag, in both languages, with the start date when there is one. The flag
// is a suggestion for the officer: nothing here routes, rejects or moves the case. The case page itself imports with
// the "@/" alias, so its wiring is checked from source, as the other wiring tests do.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../lib/i18n';
import { CostsSuitFlag } from './screening-r23';

const escaped = (text: string) => text.replace(/'/g, '&#x27;');
const render = (lang: Lang, startedOn: string | null) => renderToStaticMarkup(createElement(CostsSuitFlag, { lang, startedOn }));

describe.each(['en', 'sw'] as const)('the R23 flag in %s', (lang: Lang) => {
  it('says what the complainant said, and that the officer decides, with the start date when there is one', () => {
    const html = render(lang, '2026-03-04');
    expect(html).toContain(escaped(t(lang, 'officer.screening.r23')));
    expect(html).toContain(escaped(t(lang, 'officer.screening.r23_date').replace('{date}', '2026-03-04')));
  });

  it('shows no date line when there is no date', () => {
    const html = render(lang, null);
    expect(html).toContain(escaped(t(lang, 'officer.screening.r23')));
    expect(html).not.toContain(t(lang, 'officer.screening.r23_date').split('{date}')[0]!);
  });
});

describe('the case page panel', () => {
  const source = readFileSync(fileURLToPath(new URL('./officer-pages.tsx', import.meta.url)), 'utf8');

  it('shows the R23 flag only for a case that carries R23_COSTS_SUIT, with the date it was given', () => {
    expect(source).toMatch(/screening\.flags\.includes\("R23_COSTS_SUIT"\)\s*\?\s*\(\s*<CostsSuitFlag lang=\{lang\} startedOn=\{view\.screening\?\.costsSuitStartedOn \?\? null\} \/>/);
  });
});
