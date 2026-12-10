// Pins the page width: the main containers use the wide column (max-w-6xl), sign-in and track stay narrow,
// long prose stays capped, and the dashboard table scrolls sideways on a phone instead of widening the page.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

const WIDE_PAGES = [
  './dashboard-page.tsx',
  './intake-form.tsx',
  './officer-pages.tsx',
  './respond-page.tsx',
  './home-page.tsx',
  './site-header.tsx',
];

describe('page width', () => {
  it.each(WIDE_PAGES)('%s uses the wide column and not the old narrow ones', (file) => {
    const src = read(file);
    expect(src).toContain('max-w-6xl');
    expect(src).not.toMatch(/max-w-(3xl|5xl)/);
  });

  it('sign-in and track stay narrow', () => {
    expect(read('./staff-pages.tsx')).toContain('max-w-md');
    expect(read('../app/(en)/track/page.tsx')).toContain('max-w-md');
    expect(read('../app/(sw)/sw/track/page.tsx')).toContain('max-w-md');
  });

  it('the intake lead paragraph stays capped at a readable line length', () => {
    expect(read('./intake-form.tsx')).toContain('max-w-[60ch]');
  });

  it('the dashboard table scrolls sideways on a narrow screen', () => {
    const src = read('./dashboard-page.tsx');
    expect(src).toMatch(/<div className="overflow-x-auto">\s*<table/);
  });
});
