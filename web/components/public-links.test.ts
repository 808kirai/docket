// Every public page has a way home and a way to staff sign-in; the home page has the two actions a visitor came for.
// Each path is checked in both languages, so a Kiswahili page never sends the reader to an English one.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../lib/i18n';
import { HomePage, HOME_ACTIONS } from './home-page';
import { SiteHeader, STAFF_SIGN_IN_FOR } from './site-header';

/** Escapes text for use inside a regular expression. */
function escapeForRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The href of the link whose visible text is `text`, or null when there is no such link. */
function hrefFor(html: string, text: string): string | null {
  const pattern = new RegExp("<a[^>]*href=\"([^\"]*)\"[^>]*>" + escapeForRegExp(text) + "</a>");
  const match = pattern.exec(html);
  return match ? match[1]! : null;
}

describe.each(['en', 'sw'] as const)('public links in %s', (lang: Lang) => {
  const home = renderToStaticMarkup(createElement(HomePage, { lang }));
  const header = renderToStaticMarkup(createElement(SiteHeader, { lang }));
  const prefix = lang === 'sw' ? '/sw' : '';

  it('the home page links to making a complaint and to checking a case, with the right path', () => {
    expect(hrefFor(home, t(lang, 'home.action.complaint'))).toBe(`${prefix}/intake`);
    expect(hrefFor(home, t(lang, 'home.action.track'))).toBe(`${prefix}/track`);
    expect(HOME_ACTIONS[lang]).toEqual({ complaint: `${prefix}/intake`, track: `${prefix}/track` });
  });

  it('every public page header links to staff sign-in, with the right path', () => {
    expect(hrefFor(header, t(lang, 'nav.staffSignIn'))).toBe(`${prefix}/staff/sign-in`);
    expect(STAFF_SIGN_IN_FOR[lang]).toBe(`${prefix}/staff/sign-in`);
  });

  it('every public page header links home, with the right path', () => {
    expect(hrefFor(header, t(lang, 'app.shortName'))).toBe(lang === 'sw' ? '/sw' : '/');
  });

  it('the header and the synthetic-data note still show', () => {
    expect(header).toContain(t(lang, 'banner.syntheticData'));
  });
});

describe('the track pages carry the site header', () => {
  it.each([
    ['en', 'app/(en)/track/page.tsx'],
    ['sw', 'app/(sw)/sw/track/page.tsx'],
  ])('%s: the track page renders SiteHeader in its own language', (lang, path) => {
    const text = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
    expect(text).toContain(`<SiteHeader lang="${lang}" />`);
  });
});
