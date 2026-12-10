// The staff links by role and language: an officer gets the queue, a senior officer also the dashboard, a role with
// neither gets no nav. The staff home and the queue and case routes pass the role the page checked (read from source,
// since those pages import server code).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../lib/i18n';
import { StaffNav } from './staff-nav';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const nav = (lang: Lang, role: string | null) => renderToStaticMarkup(createElement(StaffNav, { lang, role }));

describe.each(['en', 'sw'] as const)('the staff nav in %s', (lang: Lang) => {
  const queue = lang === 'sw' ? '/sw/staff/queue' : '/staff/queue';
  const dashboard = lang === 'sw' ? '/sw/staff/dashboard' : '/staff/dashboard';

  it('an officer gets the case queue, and no dashboard', () => {
    const html = nav(lang, 'officer');
    expect(html).toContain(`href="${queue}"`);
    expect(html).toContain(t(lang, 'staff.nav.queue'));
    expect(html).not.toContain(dashboard);
  });

  it('a senior officer gets the case queue and the dashboard', () => {
    const html = nav(lang, 'senior_officer');
    expect(html).toContain(`href="${queue}"`);
    expect(html).toContain(`href="${dashboard}"`);
    expect(html).toContain(t(lang, 'staff.nav.dashboard'));
  });

  it('the Commissioner gets the dashboard, and not the queue', () => {
    const html = nav(lang, 'commissioner');
    expect(html).toContain(`href="${dashboard}"`);
    expect(html).not.toContain(`href="${queue}"`);
  });

  it('a role with neither, or no role, gets no nav at all', () => {
    expect(nav(lang, 'advocate')).toBe('');
    expect(nav(lang, null)).toBe('');
  });

});

describe('the staff home and the officer pages', () => {
  it('the staff home passes the signed-in role to its frame, so the nav shows', () => {
    expect(read('./staff-pages.tsx')).toContain('role={result.status === "ok" ? result.role : null}');
  });

  it('the staff nav component is the one the pages use', () => {
    expect(read('./staff-pages.tsx')).toContain('StaffNav');
    expect(read('./officer-pages.tsx')).toContain('StaffNav');
  });
});

describe('the routes pass the role the page checked', () => {
  it.each([
    ['app/(en)/staff/queue/page.tsx', 'staffRole={staff.role}'],
    ['app/(sw)/sw/staff/queue/page.tsx', 'staffRole={staff.role}'],
    ['app/(en)/staff/cases/[id]/page.tsx', 'staffRole={staff.role}'],
    ['app/(sw)/sw/staff/cases/[id]/page.tsx', 'staffRole={staff.role}'],
    ['app/(en)/staff/dashboard/page.tsx', 'staffRole={staff.role}'],
    ['app/(sw)/sw/staff/dashboard/page.tsx', 'staffRole={staff.role}'],
  ])('%s', (path, expected) => {
    expect(read(`../${path}`)).toContain(expected);
  });

  it('the dashboard shows the nav', () => {
    expect(read('./dashboard-page.tsx')).toContain('<StaffNav');
  });

  it('the case page has Back to the queue, and the officer page uses the nav', () => {
    expect(read('./officer-pages.tsx')).toContain('officer.case.backToQueue');
    expect(read('./officer-pages.tsx')).toContain('<StaffNav');
  });
});
