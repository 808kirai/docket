// Every staff page shows the site header and the "Synthetic data only" strip, in English and Kiswahili. The strip is set
// once per language in the staff layout, so a page under staff/ gets it without its own copy.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../../../lib/i18n';
import EnStaffLayout from './layout';
import SwStaffLayout from '../../(sw)/sw/staff/layout';

const HERE = dirname(fileURLToPath(import.meta.url));

const STAFF_ROOTS: Array<{ lang: Lang; dir: string; layout: (p: { children: ReactNode }) => ReactElement }> = [
  { lang: 'en', dir: HERE, layout: EnStaffLayout },
  { lang: 'sw', dir: join(HERE, '..', '..', '(sw)', 'sw', 'staff'), layout: SwStaffLayout },
];

function pagesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pagesUnder(path);
    return name === 'page.tsx' ? [path] : [];
  });
}

describe('staff pages show the synthetic-data strip in both languages', () => {
  it.each(STAFF_ROOTS)('the $lang staff layout renders the strip and its language', ({ lang, layout }) => {
    const html = renderToStaticMarkup(createElement(layout, null, createElement('p', null, 'STAFF-PAGE-CHILD')));
    expect(html).toContain(`lang="${lang}"`);
    expect(html).toContain(t(lang, 'banner.syntheticData'));
    expect(html).toContain('STAFF-PAGE-CHILD');
  });

  it.each(STAFF_ROOTS)('every $lang staff page sits under a staff layout', ({ dir }) => {
    expect(existsSync(join(dir, 'layout.tsx'))).toBe(true);
    expect(pagesUnder(dir).length).toBeGreaterThan(0);
  });

  it('the staff frame no longer adds a second copy of the header', () => {
    const src = readFileSync(join(HERE, '..', '..', '..', 'components', 'staff-pages.tsx'), 'utf8');
    expect(src).not.toContain('SiteHeader');
  });
});
