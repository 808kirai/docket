// A quoted citation counts only if the words are in the corpus. The check is exact: the only change
// allowed is to collapse runs of whitespace to one space (and trim the ends). No case change, no
// punctuation change, no word change. A quote shorter than MIN_QUOTE_LENGTH is refused, so a single
// word can never pass as a citation.
export const MIN_QUOTE_LENGTH = 20;

export function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function quoteIsVerbatim(quote: string, chunkText: string): boolean {
  const wanted = collapse(quote);
  if (wanted.length < MIN_QUOTE_LENGTH) return false;
  return collapse(chunkText).includes(wanted);
}
