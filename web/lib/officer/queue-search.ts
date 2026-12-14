// Search on the case queue, by file reference only: "ACC/2026/000001", or a bare number such as "1" or "000001".
// The queue's own rows are filtered in memory, so the text the officer types never reaches a database filter.
// The queue shows only open cases, so the search covers the same rows.

/** The longest text the search box accepts. A full reference is 15 characters. */
export const SEARCH_MAX = 20;

export type QueueSearch =
  | { kind: 'none' }
  | { kind: 'invalid' }
  | { kind: 'reference'; reference: string }
  | { kind: 'number'; number: string };

const REFERENCE = /^ACC\/(\d{4})\/(\d{1,6})$/i;
const NUMBER = /^\d{1,6}$/;

/** Reads the search box. An empty box is 'none'; anything not in the two accepted forms is 'invalid'. */
export function parseQueueSearch(raw: string | null | undefined): QueueSearch {
  if (raw === null || raw === undefined) return { kind: 'none' };
  const text = raw.trim();
  if (text === '') return { kind: 'none' };
  if (text.length > SEARCH_MAX) return { kind: 'invalid' };
  const reference = REFERENCE.exec(text);
  if (reference) return { kind: 'reference', reference: `ACC/${reference[1]}/${reference[2]!.padStart(6, '0')}` };
  if (NUMBER.test(text)) return { kind: 'number', number: text.padStart(6, '0') };
  return { kind: 'invalid' };
}

/** The rows that match the search. A 'number' matches that sequence number in any year. */
export function matchQueueRows<T extends { reference: string }>(rows: readonly T[], search: QueueSearch): T[] {
  if (search.kind === 'reference') return rows.filter((row) => row.reference.toUpperCase() === search.reference);
  if (search.kind === 'number') return rows.filter((row) => row.reference.endsWith(`/${search.number}`));
  return [...rows];
}

export interface QueueSearchView<T> {
  /** The rows to list: all of them unless a valid search narrowed them. */
  rows: T[];
  /** What the page shows about the search. */
  search: { value: string; state: QueueSearch['kind']; none: boolean };
}

/** The queue as the page shows it for the text in the search box. An invalid search shows all rows and a hint. */
export function queueSearchView<T extends { reference: string }>(rows: readonly T[], raw: string | null | undefined): QueueSearchView<T> {
  const search = parseQueueSearch(raw);
  const value = (raw ?? '').trim().slice(0, SEARCH_MAX);
  if (search.kind === 'none' || search.kind === 'invalid') {
    return { rows: [...rows], search: { value, state: search.kind, none: false } };
  }
  const matched = matchQueueRows(rows, search);
  return { rows: matched, search: { value, state: search.kind, none: matched.length === 0 } };
}
