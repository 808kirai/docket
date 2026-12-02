// A quoted citation counts only if the words are in the corpus. The check is exact, with three
// allowed differences, applied to both the quote and the chunk before comparing:
//   - runs of whitespace become one space (and the ends are trimmed);
//   - typographic quotes and apostrophes become straight ones (’ ‘ “ ” to ' and ");
//   - dashes become a hyphen (– — to -).
// Nothing else changes: no case change, no letter, digit or punctuation change, no word change.
// A quote shorter than MIN_QUOTE_LENGTH is refused, so a single word can never pass as a citation.
export const MIN_QUOTE_LENGTH = 20;

const SINGLE_QUOTES = /[‘’]/g;
const DOUBLE_QUOTES = /[“”]/g;
const DASHES = /[–—]/g;

export function collapse(text: string): string {
  return text
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function quoteIsVerbatim(quote: string, chunkText: string): boolean {
  const wanted = collapse(quote);
  if (wanted.length < MIN_QUOTE_LENGTH) return false;
  return collapse(chunkText).includes(wanted);
}
