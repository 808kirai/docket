import { describe, expect, it } from 'vitest';
import { SEARCH_MAX, matchQueueRows, parseQueueSearch, queueSearchView } from './queue-search';

const ROWS = [
  { reference: 'ACC/2026/000001', status: 'awaiting_advocate' },
  { reference: 'ACC/2026/000012', status: 'received' },
  { reference: 'ACC/2027/000001', status: 'received' },
];

describe('reading the search box', () => {
  it('an empty or missing box is no search', () => {
    expect(parseQueueSearch(undefined)).toEqual({ kind: 'none' });
    expect(parseQueueSearch(null)).toEqual({ kind: 'none' });
    expect(parseQueueSearch('')).toEqual({ kind: 'none' });
    expect(parseQueueSearch('   ')).toEqual({ kind: 'none' });
  });

  it('a full reference is read as a reference, in capitals, whatever the case typed', () => {
    expect(parseQueueSearch('ACC/2026/000001')).toEqual({ kind: 'reference', reference: 'ACC/2026/000001' });
    expect(parseQueueSearch('acc/2026/1')).toEqual({ kind: 'reference', reference: 'ACC/2026/000001' });
    expect(parseQueueSearch('  ACC/2026/000012  ')).toEqual({ kind: 'reference', reference: 'ACC/2026/000012' });
  });

  it('a bare number of up to six digits is read as a number, padded to six', () => {
    expect(parseQueueSearch('1')).toEqual({ kind: 'number', number: '000001' });
    expect(parseQueueSearch('000001')).toEqual({ kind: 'number', number: '000001' });
    expect(parseQueueSearch('123456')).toEqual({ kind: 'number', number: '123456' });
  });

  it('anything else is invalid, including seven digits and a wrong year', () => {
    expect(parseQueueSearch('1234567')).toEqual({ kind: 'invalid' });
    expect(parseQueueSearch('ACC/26/000001')).toEqual({ kind: 'invalid' });
    expect(parseQueueSearch('ACC/2026/0000001')).toEqual({ kind: 'invalid' });
    expect(parseQueueSearch('ACC 2026 000001')).toEqual({ kind: 'invalid' });
    expect(parseQueueSearch('Mwangi')).toEqual({ kind: 'invalid' });
    expect(parseQueueSearch('+254 712 000 000')).toEqual({ kind: 'invalid' });
  });

  it('a text longer than the limit is invalid, not cut short', () => {
    expect(parseQueueSearch('1'.repeat(SEARCH_MAX))).toEqual({ kind: 'invalid' });
    expect(parseQueueSearch('1'.repeat(SEARCH_MAX + 1))).toEqual({ kind: 'invalid' });
  });

  it.each([
    "ACC/2026/000001' or 1=1 --",
    '1 or 1=1',
    '*',
    '%',
    '000001,000002',
    '(000001)',
    '000001;DROP',
    'ACC/2026/*',
    '000001&select=*',
  ])('injection text %j is invalid, so nothing is sent to the database filter', (text) => {
    expect(parseQueueSearch(text).kind).toBe('invalid');
  });
});

describe('matching the queue rows', () => {
  it('a reference matches that case only', () => {
    expect(matchQueueRows(ROWS, { kind: 'reference', reference: 'ACC/2026/000001' }).map((r) => r.reference)).toEqual(['ACC/2026/000001']);
  });

  it('a number matches that sequence number in every year', () => {
    expect(matchQueueRows(ROWS, { kind: 'number', number: '000001' }).map((r) => r.reference)).toEqual(['ACC/2026/000001', 'ACC/2027/000001']);
  });

  it('a number does not match a longer sequence that ends the same way', () => {
    expect(matchQueueRows(ROWS, { kind: 'number', number: '000012' }).map((r) => r.reference)).toEqual(['ACC/2026/000012']);
    expect(matchQueueRows([{ reference: 'ACC/2026/100001' }], { kind: 'number', number: '000001' })).toEqual([]);
  });

  it('no search keeps every row', () => {
    expect(matchQueueRows(ROWS, { kind: 'none' })).toHaveLength(3);
  });
});

describe('the queue as the page shows it', () => {
  it('a search with no match shows the no-match state and no rows', () => {
    const view = queueSearchView(ROWS, '999999');
    expect(view.rows).toEqual([]);
    expect(view.search).toEqual({ value: '999999', state: 'number', none: true });
  });

  it('a match narrows the rows and is not a no-match state', () => {
    const view = queueSearchView(ROWS, 'ACC/2026/000012');
    expect(view.rows.map((r) => r.reference)).toEqual(['ACC/2026/000012']);
    expect(view.search.none).toBe(false);
  });

  it('an invalid search shows every row and asks for the right form, without a no-match line', () => {
    const view = queueSearchView(ROWS, "1' or 1=1");
    expect(view.rows).toHaveLength(3);
    expect(view.search).toEqual({ value: "1' or 1=1", state: 'invalid', none: false });
  });

  it('no search shows every row with nothing to say about it', () => {
    expect(queueSearchView(ROWS, undefined)).toEqual({ rows: ROWS, search: { value: '', state: 'none', none: false } });
  });
});
