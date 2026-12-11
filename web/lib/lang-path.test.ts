// The language switch keeps the page. Every route pair is checked, from the app folders themselves, so a new page with
// no twin in the other language fails here.
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ONE_OFF_PARAMS, pathIn, switchHref } from './lang-path';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', 'app');

/** The routes under a folder, as paths with sample values for the dynamic parts. */
function routes(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routes(path, root);
    if (name !== 'page.tsx') return [];
    const parts = relative(root, dir).split(sep).filter(Boolean);
    return [`/${parts.map((part) => (part === '[id]' ? 'a1b2' : part === '[token]' ? 'tok3n' : part)).join('/')}`];
  });
}

const english = routes(join(APP, '(en)'));
const kiswahili = routes(join(APP, '(sw)', 'sw')).map((path) => (path === '/' ? '/sw' : `/sw${path}`));

describe('every page has the same page in the other language', () => {
  it('finds the pages, including a case and an advocate link', () => {
    expect(english).toEqual(expect.arrayContaining(['/', '/intake', '/track', '/respond/tok3n', '/staff/queue', '/staff/cases/a1b2', '/staff/dashboard']));
  });

  it.each(english)('%s goes to its Kiswahili page and back', (path) => {
    const other = pathIn('sw', path);
    expect(kiswahili).toContain(other);
    expect(pathIn('en', other)).toBe(path);
    expect(switchHref('sw', path)).toBe(other);
    expect(switchHref('en', other)).toBe(path);
  });

  it('there is no Kiswahili page without an English one', () => {
    expect(kiswahili.map((path) => pathIn('en', path)).sort()).toEqual([...english].sort());
  });

  it('asking for the language already shown changes nothing', () => {
    for (const path of english) expect(pathIn('en', path)).toBe(path);
    for (const path of kiswahili) expect(pathIn('sw', path)).toBe(path);
  });

  it('a path that only starts with the letters "sw" is not treated as Kiswahili', () => {
    expect(pathIn('en', '/swimming')).toBe('/swimming');
    expect(pathIn('sw', '/swimming')).toBe('/sw/swimming');
  });
});

describe('the query string', () => {
  it('drops the keys that report what just happened', () => {
    const query = ONE_OFF_PARAMS.map((key) => `${key}=1`).join('&');
    expect(switchHref('sw', '/staff/cases/a1b2', query)).toBe('/sw/staff/cases/a1b2');
  });

  it('keeps the rest, such as an officer\'s register search', () => {
    expect(switchHref('sw', '/staff/cases/a1b2', 'vq=Wakili+Sampuli&vadm=DEMO%2F1&clock=done'))
      .toBe('/sw/staff/cases/a1b2?vq=Wakili+Sampuli&vadm=DEMO%2F1');
  });

  it('moves the page sign-in returns to into the same language', () => {
    expect(switchHref('sw', '/staff/sign-in', 'next=%2Fstaff%2Fcases%2Fa1b2&error=wrong'))
      .toBe('/sw/staff/sign-in?next=%2Fsw%2Fstaff%2Fcases%2Fa1b2');
    expect(switchHref('en', '/sw/staff/sign-in', 'next=%2Fsw%2Fstaff')).toBe('/staff/sign-in?next=%2Fstaff');
  });

  it('leaves a next that is not a path on this site as it is, for sign-in to refuse', () => {
    expect(switchHref('sw', '/staff/sign-in', 'next=%2F%2Fevil.test')).toBe('/sw/staff/sign-in?next=%2F%2Fevil.test');
  });

  it('with no address to go by, it is the home page', () => {
    expect(switchHref('sw', null)).toBe('/sw');
    expect(switchHref('en', undefined, 'clock=done')).toBe('/');
  });

  it('switching there and back returns the same address (property)', () => {
    const segment = fc.stringMatching(/^[a-z0-9-]{1,12}$/).filter((part) => part !== 'sw');
    fc.assert(fc.property(fc.array(segment, { maxLength: 4 }), (parts) => {
      const path = `/${parts.join('/')}`;
      expect(switchHref('en', switchHref('sw', path))).toBe(path);
    }));
  });
});
