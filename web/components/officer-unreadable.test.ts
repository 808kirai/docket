// A case-page section shows the "could not load" line only when its read failed. An empty section that loaded
// shows nothing, so an empty list is never mistaken for a failed read. Written with createElement (no JSX), so the
// file is a plain .ts that vitest runs.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from '../lib/i18n';
import { UnreadableLine } from './officer-unreadable';

const line = (lang: 'en' | 'sw', unreadable: Parameters<typeof UnreadableLine>[0]['unreadable'], section: Parameters<typeof UnreadableLine>[0]['section']) =>
  renderToStaticMarkup(createElement(UnreadableLine, { lang, unreadable, section }));

describe('the line for a section that could not load', () => {
  it('shows the line in both languages for a failed section', () => {
    for (const lang of ['en', 'sw'] as const) {
      const html = line(lang, ['deadlines'], 'deadlines');
      expect(html).toContain(t(lang, 'officer.case.section_unreadable'));
      expect(html).toContain('role="alert"');
    }
  });

  it('shows nothing for a section that loaded and is empty', () => {
    expect(line('en', ['drafts'], 'deadlines')).toBe('');
    expect(line('en', [], 'audit')).toBe('');
  });
});

describe('the case page wires each section to its own line', () => {
  const page = readFileSync(new URL('./officer-pages.tsx', import.meta.url), 'utf8');

  it('has exactly one UnreadableLine for each of the four sections, named after that section', () => {
    const names = [...page.matchAll(/<UnreadableLine[^>]*\bsection="([a-z]+)"/g)].map((m) => m[1]).sort();
    expect(names).toEqual(['audit', 'deadlines', 'drafts', 'suggestions']);
  });
});
