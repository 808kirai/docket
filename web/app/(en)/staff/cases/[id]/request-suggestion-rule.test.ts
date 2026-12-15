// A rule outcome is never stored, so the page must not say "stored below". It says the rules already answer (ai=rule),
// or that the officer chooses between the options shown (ai=both). The staff check, database and assistant are faked.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new RedirectSignal(to); } }));

const state = vi.hoisted(() => ({
  role: 'ok' as 'ok' | 'forbidden',
  suggest: vi.fn(async (): Promise<unknown> => ({ status: 'suggested' })),
  corpusReads: [] as string[],
  corpusOptions: [] as unknown[],
  corpusFails: false,
  createRestCalls: [] as { serviceKey: string }[],
  officerClient: { tag: 'officer' },
  serviceClient: { tag: 'service' },
}));

vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: async () => (state.role === 'ok' ? { status: 'ok', userId: 'u1', role: 'officer' } : { status: 'forbidden' }),
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: async () => state.officerClient,
}));
vi.mock('../../../../../lib/advocate-link/rest', () => ({
  createRest: (options: { serviceKey: string }) => { state.createRestCalls.push({ serviceKey: options.serviceKey }); return state.serviceClient; },
}));
vi.mock('../../../../../lib/mandate/corpus-files', () => ({
  readCorpusFiles: (dir: string, options: unknown) => {
    state.corpusReads.push(dir);
    state.corpusOptions.push(options);
    if (state.corpusFails) throw new Error('no such folder');
    return [];
  },
}));
vi.mock('../../../../../lib/mandate/case-suggest', () => ({
  suggestForCase: (...args: unknown[]) => state.suggest(...(args as [])),
}));

import { requestSuggestion } from './actions';

const CASE_ID = '22222222-2222-4222-8222-222222222222';

function form(): FormData {
  const data = new FormData();
  data.set('lang', 'en');
  data.set('caseId', CASE_ID);
  return data;
}

async function destination(run: () => Promise<void>): Promise<string> {
  try {
    await run();
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

beforeEach(() => {
  state.role = 'ok';
  state.suggest = vi.fn(async (): Promise<unknown> => ({ status: 'suggested' }));
  state.corpusReads = [];
  state.corpusOptions = [];
  state.corpusFails = false;
  state.createRestCalls = [];
  vi.stubEnv('MANDATE_CORPUS_DIR', '/srv/corpus');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-value');
});

describe('requestSuggestion when the rules answer', () => {
  it('a rule route goes back with ai=rule, not ai=1', async () => {
    state.suggest = vi.fn(async (): Promise<unknown> => ({ status: 'rule', route: 'out_of_scope_other_body', flags: ['R14_OUT_OF_SCOPE_RESPONDENT'], reliesOn: 'rule', bothOptions: false }));
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=rule$/);
  });

  it('a rule route shown beside R20 goes back with ai=both', async () => {
    state.suggest = vi.fn(async (): Promise<unknown> => ({ status: 'rule', route: 'redirect_not_advocate', flags: ['R15_NOT_ON_ROLL', 'R20_FORGERY_OR_FRAUD'], reliesOn: 'rule', bothOptions: true }));
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=both$/);
  });

  it('both options goes back with ai=both', async () => {
    state.suggest = vi.fn(async (): Promise<unknown> => ({ status: 'both_options', route: null, flags: ['R20_FORGERY_OR_FRAUD'], reliesOn: 'officer' }));
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=both$/);
  });

  it('a model suggestion and a discarded one still go back with ai=1', async () => {
    state.suggest = vi.fn(async (): Promise<unknown> => ({ status: 'suggested' }));
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=1$/);
    state.suggest = vi.fn(async (): Promise<unknown> => ({ status: 'discarded', reason: 'no_citation' }));
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=1$/);
  });
});
