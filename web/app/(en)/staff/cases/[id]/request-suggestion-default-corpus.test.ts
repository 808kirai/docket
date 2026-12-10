// The unset case: when MANDATE_CORPUS_DIR is not set at all, the suggestion reads the bundled copy (DEFAULT_CORPUS_DIR),
// not a folder and not a refusal. request-suggestion.test.ts covers the set and the empty values; this file covers the
// one that must read the bundle. The staff check, database, corpus and assistant are faked, as in that file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new RedirectSignal(to); } }));

const state = vi.hoisted(() => ({
  suggest: vi.fn(async (): Promise<unknown> => ({ status: 'suggested' })),
  corpusReads: [] as string[],
  corpusOptions: [] as unknown[],
  corpusFails: null as null | { code?: string; name?: string },
  officerClient: { tag: 'officer' },
  serviceClient: { tag: 'service' },
}));

vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: async () => ({ status: 'ok', userId: 'u1', role: 'officer' }),
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: async () => state.officerClient,
}));
vi.mock('../../../../../lib/advocate-link/rest', () => ({
  createRest: () => state.serviceClient,
}));
vi.mock('../../../../../lib/mandate/corpus-files', () => ({
  readCorpusFiles: (dir: string, options: unknown) => {
    state.corpusReads.push(dir);
    state.corpusOptions.push(options);
    if (state.corpusFails) throw Object.assign(new Error('a message with /some/path in it'), state.corpusFails);
    return [];
  },
}));
vi.mock('../../../../../lib/mandate/case-suggest', () => ({
  suggestForCase: (...args: unknown[]) => state.suggest(...(args as [])),
}));

import { requestSuggestion } from './actions';
import { DEFAULT_CORPUS_DIR } from '../../../../../lib/mandate/corpus-default';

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
  state.suggest = vi.fn(async (): Promise<unknown> => ({ status: 'suggested' }));
  state.corpusReads = [];
  state.corpusOptions = [];
  state.corpusFails = null;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key-value');
  delete process.env.MANDATE_CORPUS_DIR;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('requestSuggestion with MANDATE_CORPUS_DIR not set', () => {
  it('reads the bundled corpus folder, checked as production', async () => {
    await destination(() => requestSuggestion(form()));
    expect(state.corpusReads).toEqual([DEFAULT_CORPUS_DIR]);
    expect(state.corpusOptions).toEqual([{ production: true }]);
  });

  it('makes the suggestion (ai=1) and does not send the officer to ai=corpus', async () => {
    const to = await destination(() => requestSuggestion(form()));
    expect(to).toMatch(/\?ai=1$/);
    expect(to).not.toMatch(/ai=corpus/);
    expect(state.suggest).toHaveBeenCalledTimes(1);
  });

  it('when the bundled copy cannot be read, logs the errno code (no path) and goes back with ai=corpus', async () => {
    state.corpusFails = { code: 'ENOENT' };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await destination(() => requestSuggestion(form()))).toMatch(/\?ai=corpus$/);
    expect(state.suggest).not.toHaveBeenCalled();
    const line = String(log.mock.calls[0]?.[0] ?? '');
    expect(line).toContain('(ENOENT)');
    expect(line).not.toContain('/some/path');
  });
});
