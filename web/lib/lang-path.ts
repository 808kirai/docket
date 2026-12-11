// Where the language switch goes: the same page in the other language. Every page under / has its twin under /sw.
import type { Lang } from './i18n';

/** Query keys that report what has just happened (a move, a refusal, a save). They are not carried to the other page. */
export const ONE_OFF_PARAMS = [
  'done', 'error', 'ai', 'review', 'saved', 'row', 'upload', 'clock', 'draft', 'issued', 'settle', 'settlement', 'verified',
] as const;

/** The path of the same page in `lang`. */
export function pathIn(lang: Lang, path: string): string {
  const bare = path === '/sw' ? '/' : path.startsWith('/sw/') || path.startsWith('/sw?') ? path.slice(3) || '/' : path;
  if (lang === 'en') return bare;
  return bare === '/' ? '/sw' : `/sw${bare}`;
}

/**
 * The address the switch links to. The query is kept, without the one-off keys. `next` (where sign-in returns to) is a
 * path on this site, so it changes language too. With no path to go by, it is the home page.
 */
export function switchHref(lang: Lang, pathname: string | null | undefined, query = ''): string {
  if (!pathname) return pathIn(lang, '/');
  const params = new URLSearchParams(query);
  for (const key of ONE_OFF_PARAMS) params.delete(key);
  const next = params.get('next');
  if (next && next.startsWith('/') && !next.startsWith('//')) params.set('next', pathIn(lang, next));
  const kept = params.toString();
  return kept ? `${pathIn(lang, pathname)}?${kept}` : pathIn(lang, pathname);
}
