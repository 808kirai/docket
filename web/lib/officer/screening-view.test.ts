// The officer sees the stored screening flags as a suggestion, with the redirect names (R14, R15).
import { describe, it, expect } from 'vitest';
import { loadCase } from './data';
import type { Rest } from '../advocate-link/rest';

const CASE_ID = '11111111-1111-4111-8111-111111111111';

function fakeRest(rows: Record<string, Record<string, unknown>[]>) {
  const queries: string[] = [];
  const rest = {
    select: async (table: string, query: string) => {
      queries.push(`${table}?${query}`);
      return rows[table] ?? [];
    },
  } as unknown as Rest;
  return { rest, queries };
}

describe('the screening flags on the case view', () => {
  it('reads the type and the flags stored with the case, as a suggestion', async () => {
    const { rest, queries } = fakeRest({
      cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000002', status: 'received', respondent_type: 'magistrate', screening_flags: ['R14_OUT_OF_SCOPE_RESPONDENT'] }],
    });
    const view = await loadCase(rest, CASE_ID);
    expect(view?.screening).toEqual({ respondentType: 'magistrate', flags: ['R14_OUT_OF_SCOPE_RESPONDENT'] });
    expect(queries[0]).toContain('screening_flags');
  });

  it('gives no screening when the case has none stored', async () => {
    const { rest } = fakeRest({ cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000003', status: 'received' }] });
    const view = await loadCase(rest, CASE_ID);
    expect(view?.screening).toBeUndefined();
  });
});

describe('a case with no respondent type', () => {
  it('shows no screening, rather than the text "null" as a type', async () => {
    const { rest } = fakeRest({ cases: [{ id: CASE_ID, file_ref: 'ACC/2026/000004', status: 'received', respondent_type: null, screening_flags: [] }] });
    const view = await loadCase(rest, CASE_ID);
    expect(view?.screening).toBeUndefined();
  });
});
