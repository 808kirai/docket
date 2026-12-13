// R23 on the officer's case view: the flag is stored with the case, and the start date the complainant gave is read
// from the saved form only for a flagged case. A failed or unreadable date never hides the flag.
import { describe, expect, it } from 'vitest';
import { loadCase } from './data';
import type { Rest } from '../advocate-link/rest';

const CASE_ID = '11111111-1111-4111-8111-111111111111';

function fakeRest(rows: Record<string, Record<string, unknown>[]>, failTable?: string) {
  const queries: string[] = [];
  const rest = {
    select: async (table: string, query: string) => {
      queries.push(`${table}?${query}`);
      if (table === failTable) throw new Error('refused');
      return rows[table] ?? [];
    },
  } as unknown as Rest;
  return { rest, queries };
}

const flagged = { id: CASE_ID, file_ref: 'ACC/2026/000005', status: 'received', respondent_type: 'advocate', screening_flags: ['R15_VERIFICATION_PENDING', 'R23_COSTS_SUIT'] };

describe('the R23 flag on the case view', () => {
  it('gives the stored flags and the start date from this case\'s saved form', async () => {
    const { rest, queries } = fakeRest({ cases: [flagged], help_forms: [{ form: { s11i_proceedings_start_date: '2026-03-04' } }] });
    const view = await loadCase(rest, CASE_ID);
    expect(view?.screening).toEqual({ respondentType: 'advocate', flags: ['R15_VERIFICATION_PENDING', 'R23_COSTS_SUIT'], costsSuitStartedOn: '2026-03-04' });
    expect(queries).toContain(`help_forms?select=form&case_id=eq.${CASE_ID}&limit=1`);
  });

  it('reads no saved form for a case that is not flagged', async () => {
    const { rest, queries } = fakeRest({ cases: [{ ...flagged, screening_flags: ['R15_VERIFICATION_PENDING'] }], help_forms: [{ form: { s11i_proceedings_start_date: '2026-03-04' } }] });
    const view = await loadCase(rest, CASE_ID);
    expect(view?.screening).toEqual({ respondentType: 'advocate', flags: ['R15_VERIFICATION_PENDING'] });
    expect(queries.some((q) => q.startsWith('help_forms'))).toBe(false);
  });

  it('keeps the flag, with no date, when the date is missing, not a date, or cannot be read', async () => {
    for (const forms of [[], [{ form: {} }], [{ form: { s11i_proceedings_start_date: '04/03/2026' } }]]) {
      const { rest } = fakeRest({ cases: [flagged], help_forms: forms });
      const view = await loadCase(rest, CASE_ID);
      expect(view?.screening?.flags).toContain('R23_COSTS_SUIT');
      expect(view?.screening?.costsSuitStartedOn).toBeNull();
    }
    const { rest } = fakeRest({ cases: [flagged] }, 'help_forms');
    const view = await loadCase(rest, CASE_ID);
    expect(view?.screening?.flags).toContain('R23_COSTS_SUIT');
    expect(view?.screening?.costsSuitStartedOn).toBeNull();
  });
});
