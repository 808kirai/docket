// The officer's request for a suggestion is refused, and logged, from a status where no route can be chosen: the page does
// not offer it there, and this holds against the same request made some other way. The staff check, the database, the
// corpus and the assistant are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CASE_STATUSES, ROUTE_ALLOWED_FROM } from '../../../../../lib/rules/constants';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new RedirectSignal(to); } }));

const state = vi.hoisted(() => ({
  status: 'preliminary_enquiry' as string | Error | null,
  suggest: vi.fn(async (): Promise<unknown> => ({ status: 'suggested' })),
}));

vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: async () => ({ status: 'ok', userId: 'u1', role: 'officer' }),
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: async () => ({
    select: async () => {
      if (state.status instanceof Error) throw state.status;
      return state.status === null ? [] : [{ status: state.status }];
    },
  }),
}));
vi.mock('../../../../../lib/advocate-link/rest', () => ({ createRest: () => ({}) }));
vi.mock('../../../../../lib/mandate/corpus-files', () => ({ readCorpusFiles: () => [] }));
vi.mock('../../../../../lib/mandate/case-suggest', () => ({
  suggestForCase: (...args: unknown[]) => state.suggest(...(args as [])),
}));

import { requestSuggestion } from './actions';

const CASE_ID = '22222222-2222-4222-8222-222222222222';

async function destination(): Promise<string> {
  const data = new FormData();
  data.set('lang', 'en');
  data.set('caseId', CASE_ID);
  try {
    await requestSuggestion(data);
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

let logged: unknown[][];

beforeEach(() => {
  state.status = 'preliminary_enquiry';
  state.suggest = vi.fn(async () => ({ status: 'suggested' }));
  vi.stubEnv('MANDATE_CORPUS_DIR', '/srv/corpus');
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { logged.push(args); });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a suggestion is asked for only from a status where a route can be chosen', () => {
  it.each(CASE_STATUSES)('%s', async (status) => {
    state.status = status;
    const open = Object.values(ROUTE_ALLOWED_FROM).some((from) => (from as readonly string[]).includes(status));
    const to = await destination();
    if (open) {
      expect(to).toMatch(/\?ai=1$/);
      expect(state.suggest).toHaveBeenCalledTimes(1);
      expect(logged).toEqual([]);
    } else {
      expect(to).toMatch(/\?ai=0$/);
      expect(state.suggest).not.toHaveBeenCalled();
      expect(logged).toEqual([[`suggestion action failed: not offered at status ${status}`]]);
    }
  });

  it('Brian\'s case, awaiting the advocate, is refused', async () => {
    state.status = 'awaiting_advocate';
    expect(await destination()).toMatch(/\?ai=0$/);
    expect(state.suggest).not.toHaveBeenCalled();
  });

  it.each([[null], [new Error('down')]])('a status that cannot be read holds nothing back: %o', async (status) => {
    state.status = status;
    expect(await destination()).toMatch(/\?ai=1$/);
    expect(state.suggest).toHaveBeenCalledTimes(1);
  });
});
