// Pins the page layout (docs/design.md, Layout): every page uses the full width of the screen through the shared
// `page` container, nothing is centred in a narrow column, long prose stays capped at a readable line length, the
// header keeps its controls in one row, and the dashboard table scrolls sideways on a phone instead of widening the page.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

const PAGES = [
  './dashboard-page.tsx',
  './intake-form.tsx',
  './officer-pages.tsx',
  './respond-page.tsx',
  './home-page.tsx',
  './site-header.tsx',
  './staff-pages.tsx',
  './not-found-page.tsx',
  '../app/(en)/track/page.tsx',
  '../app/(sw)/sw/track/page.tsx',
];

describe('page layout', () => {
  it('the shared container spans the screen with a side margin and no maximum width', () => {
    const css = read('../app/globals.css');
    const rule = /@utility page \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/width:\s*100%/);
    expect(rule).toMatch(/padding-inline:\s*clamp\(/);
    expect(rule).not.toMatch(/max-width/);
  });

  it.each(PAGES)('%s uses the full-width container and is not centred in a column', (file) => {
    const src = read(file);
    expect(src).toMatch(/className="page[ "]/);
    expect(src).not.toContain('mx-auto');
    expect(src).not.toMatch(/max-w-(md|3xl|5xl|6xl)\b/);
  });

  it('the root 404 page shows the same page, in Geist, with the header', () => {
    const src = read('../app/not-found.tsx');
    expect(src).toContain('Geist(');
    expect(src).toContain('<NotFoundPage lang="en" />');
  });

  it('long paragraphs stay capped at a readable line length', () => {
    expect(read('./intake-form.tsx')).toContain('max-w-[75ch]');
    expect(read('./home-page.tsx')).toContain('max-w-[60ch]');
    expect(read('./dashboard-page.tsx')).toContain('max-w-[75ch]');
  });

  it('the header keeps the title and its controls in one row', () => {
    const src = read('./site-header.tsx');
    expect(src).toContain('justify-between');
    expect(src).not.toContain('flex-col');
    expect(src).not.toContain('absolute');
  });

  it('the dashboard table scrolls sideways on a narrow screen', () => {
    const src = read('./dashboard-page.tsx');
    expect(src).toMatch(/<div className="overflow-x-auto[^"]*">\s*<table/);
  });
});
