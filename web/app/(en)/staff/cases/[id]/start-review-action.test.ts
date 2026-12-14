// The officer starts the money review: who may, from which status, and what the database is asked. The staff check
// and the officer's REST client are faked. The failure log carries codes only: never the case id.
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CASE_STATUSES } from '../../../../../lib/rules/constants';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const CASE_ID = '22222222-2222-4222-8222-222222222222';

const state = vi.hoisted(() => ({
  role: 'officer' as string,
  allowed: [] as string[][],
  status: 'advocate_responded' as string | null,
  selects: [] as string[],
  rpcs: [] as { name: string; body: Record<string, unknown> }[],
  rpcFails: false,
}));

vi.mock('../../../../../lib/staff/require', () => ({
  // As the real guard: a signed-in staff member whose role is not in the list is forbidden.
  requireStaff: async (_lang: string, _path: string, allowed: readonly string[]) => {
    state.allowed.push([...allowed]);
    return allowed.includes(state.role) ? { status: 'ok', userId: 'u1', role: state.role } : { status: 'forbidden' };
  },
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: async () => ({
    select: async (table: string, query: string) => {
      state.selects.push(`${table} ${query}`);
      return state.status === null ? [] : [{ status: state.status }];
    },
    rpc: async (name: string, body: Record<string, unknown>) => {
      state.rpcs.push({ name, body });
      if (state.rpcFails) {
        const error = new Error('refused') as Error & { code: string };
        error.name = 'DatabaseRefusal';
        error.code = 'move_not_allowed';
        throw error;
      }
      return 'ledger_review';
    },
  }),
}));

import { startMoneyReview } from './start-review-action';

function form(lang = 'en', caseId: string = CASE_ID): FormData {
  const data = new FormData();
  data.set('lang', lang);
  data.set('caseId', caseId);
  return data;
}

async function redirectOf(work: Promise<void>): Promise<string> {
  try {
    await work;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.role = 'officer';
  state.allowed = [];
  state.status = 'advocate_responded';
  state.selects = [];
  state.rpcs = [];
  state.rpcFails = false;
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errors.mockRestore());

const logged = () => errors.mock.calls.map((call: unknown[]) => String(call[0]));

describe('on the right status', () => {
  it.each(['officer', 'senior_officer'])('a %s moves the case to ledger_review once, with no route, and goes back to the page', async (role) => {
    state.role = role;
    expect(await redirectOf(startMoneyReview(form()))).toBe(`/staff/cases/${CASE_ID}?done=1`);
    expect(state.allowed).toEqual([['officer', 'senior_officer']]);
    expect(state.selects).toEqual([`cases select=status&id=eq.${CASE_ID}&limit=1`]);
    expect(state.rpcs).toEqual([{ name: 'transition_case', body: { p_case_id: CASE_ID, p_to: 'ledger_review' } }]);
    expect(logged()).toEqual([]);
  });

  it('goes back to the Kiswahili page in Kiswahili', async () => {
    expect(await redirectOf(startMoneyReview(form('sw')))).toBe(`/sw/staff/cases/${CASE_ID}?done=1`);
    expect(state.rpcs).toHaveLength(1);
  });
});

describe('refusals', () => {
  it.each(['commissioner', 'advocate', 'complainant', ''])('role "%s" is refused before the database is asked', async (role) => {
    state.role = role;
    expect(await redirectOf(startMoneyReview(form()))).toBe(`/staff/cases/${CASE_ID}?error=start_review`);
    expect(state.selects).toEqual([]);
    expect(state.rpcs).toEqual([]);
    expect(logged()).toEqual(['start review action failed: staff forbidden']);
  });

  it('every status but advocate_responded is refused, and no move is asked for', async () => {
    const others = CASE_STATUSES.filter((s) => s !== 'advocate_responded');
    await fc.assert(fc.asyncProperty(fc.constantFrom(...others), fc.constantFrom('en', 'sw'), async (status, lang) => {
      state.status = status;
      state.rpcs = [];
      errors.mockClear();
      const to = await redirectOf(startMoneyReview(form(lang)));
      expect(to).toBe(`${lang === 'sw' ? '/sw' : ''}/staff/cases/${CASE_ID}?error=start_review`);
      expect(state.rpcs).toEqual([]);
      expect(logged()).toEqual(['start review action failed: wrong status']);
    }));
  });

  it('a case the officer cannot see is refused', async () => {
    state.status = null;
    expect(await redirectOf(startMoneyReview(form()))).toBe(`/staff/cases/${CASE_ID}?error=start_review`);
    expect(state.rpcs).toEqual([]);
    expect(logged()).toEqual(['start review action failed: no case']);
  });

  it('a case id that is not an id is refused before the database is asked', async () => {
    expect(await redirectOf(startMoneyReview(form('en', 'x&status=eq.closed')))).toContain('?error=start_review');
    expect(state.selects).toEqual([]);
    expect(state.rpcs).toEqual([]);
  });

  it('a refusal by the database goes back with the error code and logs the code only', async () => {
    state.rpcFails = true;
    expect(await redirectOf(startMoneyReview(form()))).toBe(`/staff/cases/${CASE_ID}?error=start_review`);
    expect(state.rpcs).toHaveLength(1);
    expect(logged()).toEqual(['start review action failed: refused move_not_allowed']);
    expect(logged().join(' ')).not.toContain(CASE_ID);
  });
});
