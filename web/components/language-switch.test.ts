// The header's top right: the language switch keeps the page, and public pages have a staff sign-in button under it.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t, type Lang } from '../lib/i18n';

const address = vi.hoisted(() => ({ pathname: null as string | null, query: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => address.pathname,
  useSearchParams: () => new URLSearchParams(address.query),
}));

import { SiteHeader } from './site-header';

function header(lang: Lang, props: { staff?: boolean } = {}): string {
  return renderToStaticMarkup(createElement(SiteHeader, { lang, ...props }));
}

/** The href of the link marked as being in `lang`. */
const switchLink = (html: string, lang: Lang) => new RegExp(`<a[^>]*hrefLang="${lang}"[^>]*>`, 'i').exec(html)?.[0].match(/href="([^"]*)"/)?.[1];

afterEach(() => {
  address.pathname = null;
  address.query = '';
});

describe('the language switch keeps the page', () => {
  it.each([
    ['en', '/staff/cases/a1b2', 'clock=done', 'sw', '/sw/staff/cases/a1b2'],
    ['en', '/staff/cases/a1b2', 'vq=Jane&clock=done', 'sw', '/sw/staff/cases/a1b2?vq=Jane'],
    ['sw', '/sw/staff/cases/a1b2', '', 'en', '/staff/cases/a1b2'],
    ['en', '/respond/tok3n', 'done=1', 'sw', '/sw/respond/tok3n'],
    ['sw', '/sw/staff/queue', '', 'en', '/staff/queue'],
    ['en', '/', '', 'sw', '/sw'],
  ] as const)('on the %s page %s', (lang, pathname, query, other, href) => {
    address.pathname = pathname;
    address.query = query;
    expect(switchLink(header(lang), other)).toBe(href);
  });
});

describe.each(['en', 'sw'] as const)('staff sign-in in the %s header', (lang) => {
  const prefix = lang === 'sw' ? '/sw' : '';
  const signIn = new RegExp(`<a[^>]*href="${prefix}/staff/sign-in"[^>]*>${t(lang, 'nav.staffSignIn')}</a>`);

  it('is on a public page, once, directly under the switch and not in the note strip', () => {
    const html = header(lang);
    expect(html.match(new RegExp(signIn, 'g'))).toHaveLength(1);
    // The switch's nav, then the button, then the end of the bar.
    expect(html).toMatch(new RegExp(`</nav>${signIn.source}</div></header>`));
    expect(html.slice(html.indexOf('role="note"'))).not.toContain('/staff/sign-in');
  });

  it('is not on a staff page', () => {
    expect(header(lang, { staff: true })).not.toContain('/staff/sign-in');
  });

  it('is not in either staff layout', async () => {
    const layout = lang === 'en' ? await import('../app/(en)/staff/layout') : await import('../app/(sw)/sw/staff/layout');
    expect(renderToStaticMarkup(createElement(layout.default, null, createElement('p')))).not.toContain('/staff/sign-in');
  });
});
