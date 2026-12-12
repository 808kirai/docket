// What the suggestion panel says after a request, and the case page choosing between the general line and the one for
// a case with no complaint text.
import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { hasComplaintText } from '../mandate/case-suggest';
import { aiStateOf } from './ai-state';

const CASE_ID = '22222222-2222-4222-8222-222222222222';

function restWith(rows: Record<string, unknown>[] | Error): { rest: Rest; queries: string[] } {
  const queries: string[] = [];
  const rest = {
    select: async (table: string, query: string) => {
      queries.push(`${table}?${query}`);
      if (rows instanceof Error) throw rows;
      return rows;
    },
  } as unknown as Rest;
  return { rest, queries };
}

const withText = [{ form: { s22_complaint: 'the deposit is still held' } }];

describe('hasComplaintText', () => {
  it.each([
    [[{ form: { s22_complaint: 'the deposit is still held' } }], true],
    [[{ form: { s15a_legal_work: 'buying a plot' } }], true],
    [[{ form: { s22_complaint: 'unknown', s15a_legal_work: '   ' } }], false],
    [[{ form: {} }], false],
    [[], false],
  ] as const)('%j is %s', async (rows, expected) => {
    expect(await hasComplaintText(restWith([...rows]).rest, CASE_ID)).toBe(expected);
  });

  it('reads only this case, and nothing for an id that is not an id', async () => {
    const found = restWith(withText);
    await hasComplaintText(found.rest, CASE_ID);
    expect(found.queries).toEqual([`help_forms?select=form&case_id=eq.${CASE_ID}&limit=1`]);
    const refused = restWith(withText);
    expect(await hasComplaintText(refused.rest, "x'; drop")).toBe(false);
    expect(refused.queries).toEqual([]);
  });
});

describe('aiStateOf', () => {
  it('a stored suggestion and a missing corpus need no look at the case', async () => {
    const { rest, queries } = restWith(withText);
    expect(await aiStateOf(rest, CASE_ID, '1')).toBe('asked');
    expect(await aiStateOf(rest, CASE_ID, 'corpus')).toBe('corpus');
    expect(queries).toEqual([]);
  });

  it('no request, or a value it does not know, says nothing', async () => {
    const { rest } = restWith(withText);
    expect(await aiStateOf(rest, CASE_ID, undefined)).toBeNull();
    expect(await aiStateOf(rest, CASE_ID, 'maybe')).toBeNull();
  });

  it('nothing stored on a case that has complaint text keeps the general line', async () => {
    expect(await aiStateOf(restWith(withText).rest, CASE_ID, '0')).toBe('failed');
  });

  it('nothing stored on a case with no complaint text says so', async () => {
    expect(await aiStateOf(restWith([{ form: {} }]).rest, CASE_ID, '0')).toBe('no_text');
    expect(await aiStateOf(restWith([]).rest, CASE_ID, '0')).toBe('no_text');
  });

  it('a case that cannot be read just now keeps the general line', async () => {
    expect(await aiStateOf(restWith(new Error('network down')).rest, CASE_ID, '0')).toBe('failed');
  });
});
