// The not-found page: the message in both languages, and the one way on for each kind of page (the queue on the staff
// pages, the home page everywhere else). The files that Next uses for each route group are pinned too.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../lib/i18n';
import { NotFoundPage } from './not-found-page';

const render = (lang: Lang, staff: boolean) => renderToStaticMarkup(createElement(NotFoundPage, { lang, staff }));
/** The href of the link whose text is `text` (the header has its own links, so the first link is not the one). */
const linkTo = (html: string, text: string) => {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`<a[^>]*href="([^"]*)"[^>]*>${escaped}</a>`).exec(html)?.[1] ?? null;
};

describe.each(['en', 'sw'] as const)('the not-found page in %s', (lang: Lang) => {
  const home = lang === 'sw' ? '/sw' : '/';
  const queue = lang === 'sw' ? '/sw/staff/queue' : '/staff/queue';

  it('says the page could not be found, in the page language', () => {
    const html = render(lang, false);
    expect(html).toContain(t(lang, 'notFound.title'));
    expect(html).toContain(t(lang, 'notFound.lead'));
    expect(html).toContain(`lang="${lang}"`);
  });

  it('elsewhere, the one link goes home', () => {
    const html = render(lang, false);
    expect(linkTo(html, t(lang, 'notFound.backHome'))).toBe(home);
    expect(html).not.toContain(queue);
  });

  it('on a staff page, the one link goes to the case queue', () => {
    const html = render(lang, true);
    expect(linkTo(html, t(lang, 'officer.case.backToQueue'))).toBe(queue);
  });
});

describe('the not-found files for each route group', () => {
  const file = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
  it.each([
    ['app/(en)/not-found.tsx', '<NotFoundPage lang="en" />'],
    ['app/(en)/staff/not-found.tsx', '<NotFoundPage lang="en" staff />'],
    ['app/(sw)/not-found.tsx', '<NotFoundPage lang="sw" />'],
    ['app/(sw)/sw/staff/not-found.tsx', '<NotFoundPage lang="sw" staff />'],
  ])('%s exists and renders the exact page for its group', (path, element) => {
    expect(existsSync(file(path))).toBe(true);
    expect(readFileSync(file(path), 'utf8')).toContain(element);
  });
});
