// The sign-out in the staff nav. It is the only sign-out on a signed-in staff page (the staff home no longer has its own),
// so it must render for each staff login role, in both languages, and the frame must keep rendering the nav.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../lib/i18n';
import { StaffNav } from './staff-nav';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const nav = (lang: Lang, role: string | null) => renderToStaticMarkup(createElement(StaffNav, { lang, role }));

describe.each(['en', 'sw'] as const)('the sign-out in the staff nav in %s', (lang: Lang) => {
  it.each(['officer', 'senior_officer', 'commissioner', 'admin'])('a %s can sign out from the nav', (role) => {
    const html = nav(lang, role);
    expect(html).toContain(t(lang, 'staff.signOut'));
    expect(html).toContain(`<input type="hidden" name="lang" value="${lang}"`);
  });

  it('a role that is not a staff login role gets no sign-out from the nav', () => {
    expect(nav(lang, 'complainant')).not.toContain(t(lang, 'staff.signOut'));
  });
});

describe('the staff frame keeps the nav, so the nav is the sign-out', () => {
  it('staff-pages.tsx renders the nav in its frame, for the signed-in role', () => {
    expect(read('./staff-pages.tsx')).toContain('<StaffNav lang={lang} role={role} />');
  });
});
