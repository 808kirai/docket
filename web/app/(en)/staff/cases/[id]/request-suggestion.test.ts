// The officer's request for a suggestion: who may ask, where the corpus comes from, what the page is told,
// and which client writes. The staff check, the database, the corpus and the assistant are faked.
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

describe('requestSuggestion (the officer\'s button)', () => {
  it('a role that may not ask is sent back with an error, and the assistant is not called', async () => {
    state.role = 'forbidden';
    const to = await destination(() => requestSuggestion(form()));
    expect(to).toMatch(/\?error=1$/);
    expect(state.suggest).not.toHaveBeenCalled();
    expect(state.corpusReads).toEqual([]);
  });

  it('a suggestion that was stored goes back with ai=1', async () => {
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=1$/);
    expect(state.suggest).toHaveBeenCalledTimes(1);
  });

  it('needs_human from the assistant goes back with ai=0, not ai=1', async () => {
    state.suggest = vi.fn(async () => ({ status: 'needs_human', why: 'invalid_output' }));
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=0$/);
  });

  it('an error thrown by the assistant goes back with ai=0', async () => {
    state.suggest = vi.fn(async () => { throw new Error('provider down'); });
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=0$/);
  });

  it('a corpus that is not set, or cannot be read, goes back with ai=corpus and no assistant call', async () => {
    vi.stubEnv('MANDATE_CORPUS_DIR', '');
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=corpus$/);
    expect(state.suggest).not.toHaveBeenCalled();
    vi.stubEnv('MANDATE_CORPUS_DIR', '/srv/corpus');
    state.corpusFails = true;
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=corpus$/);
    expect(state.suggest).not.toHaveBeenCalled();
  });

  it('reads the corpus from MANDATE_CORPUS_DIR only', async () => {
    await destination(() => requestSuggestion(form()));
    expect(state.corpusReads).toEqual(['/srv/corpus']);
    expect(state.corpusOptions).toEqual([{ production: true }]);
  });

  it('the service key is used for the write client; the officer\'s own session reads the case', async () => {
    await destination(() => requestSuggestion(form()));
    expect(state.createRestCalls).toEqual([{ serviceKey: 'service-key-value' }]);
    const args = (state.suggest.mock.calls[0] as unknown[])[0] as { officer: unknown; service: unknown };
    expect(args.officer).toBe(state.officerClient);
    expect(args.service).toBe(state.serviceClient);
  });
});
