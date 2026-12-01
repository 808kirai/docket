// How names and admission numbers are compared. Plain code: no AI, no guessing.

/**
 * Words people put before a name. They are dropped on both sides, so "Adv. J. Otieno" and
 * "J. Otieno" are the same query. A title is not part of a name, and it is not a legal rule.
 */
const TITLES = new Set(['adv', 'advocate', 'wakili', 'mr', 'mrs', 'ms', 'miss', 'dr', 'hon', 'prof', 'esq']);

/**
 * Lower-case words of a name, without accents, punctuation or titles, in any order.
 * "Otieno, J." and "j otieno" both give ['otieno', 'j'] and ['j', 'otieno'] (compared as a set).
 */
export function nameTokens(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((token) => token !== '' && !TITLES.has(token));
}

/** One query word fits one entry word when they are equal, or the query word is the entry word's initial. */
const tokenFits = (queryToken: string, entryToken: string): boolean =>
  queryToken === entryToken || (queryToken.length === 1 && entryToken.startsWith(queryToken));

/**
 * True when every query word fits a different word of the entry. Extra words in the entry are fine,
 * so "Otieno" fits "John Otieno Ouma". Think of it as a small matching puzzle: words are used once.
 */
export function nameFits(queryTokens: readonly string[], entryTokens: readonly string[]): boolean {
  if (queryTokens.length === 0 || queryTokens.length > entryTokens.length) return false;
  const used: boolean[] = entryTokens.map(() => false);
  const place = (i: number): boolean => {
    if (i === queryTokens.length) return true;
    for (let j = 0; j < entryTokens.length; j += 1) {
      if (used[j] || !tokenFits(queryTokens[i]!, entryTokens[j]!)) continue;
      used[j] = true;
      if (place(i + 1)) return true;
      used[j] = false;
    }
    return false;
  };
  return place(0);
}

/**
 * The same characters the database strips: JavaScript's whitespace, as in app.trimmed()
 * (db/migrations/0004). db/migrations/0007 uses this set to keep admission numbers one way.
 */
const WHITESPACE = /[\u0009-\u000D \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/g;

/**
 * One way to write an admission number: no spaces, ASCII letters in capitals. "demo / 0001" and
 * "DEMO/0001" are the same number. Only a-z are changed, so the result does not depend on the
 * locale. The database refuses any other form (advocates_admission_no_canonical), so the two
 * sides can never disagree about whether two numbers are the same.
 */
export function admissionKey(raw: string): string {
  return raw.replace(WHITESPACE, '').replace(/[a-z]/g, (letter) => letter.toUpperCase());
}
