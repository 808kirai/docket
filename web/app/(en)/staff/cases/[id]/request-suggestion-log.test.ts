// What the officer's request for a suggestion logs when it stores nothing: one "suggestion action failed:" line with
// codes only. The staff check, the database, the corpus and the assistant are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkError } from '../../../../../lib/advocate-link/errors';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new RedirectSignal(to); } }));

interface Input {
  onStage?: (stage: 'read' | 'model' | 'store') => void;
  onSkip?: (reason: string) => void;
}

const state = vi.hoisted(() => ({
  role: 'ok' as 'ok' | 'forbidden',
  suggest: vi.fn(async (_input: unknown): Promise<unknown> => ({ status: 'suggested' })),
}));

vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: async () => (state.role === 'ok' ? { status: 'ok', userId: 'u1', role: 'officer' } : { status: 'forbidden' }),
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: async () => ({}),
}));
vi.mock('../../../../../lib/advocate-link/rest', () => ({ createRest: () => ({}) }));
vi.mock('../../../../../lib/mandate/corpus-files', () => ({ readCorpusFiles: () => [] }));
vi.mock('../../../../../lib/mandate/case-suggest', () => ({
  suggestForCase: (input: unknown) => state.suggest(input),
}));

import { requestSuggestion } from './actions';

const CASE_ID = '22222222-2222-4222-8222-222222222222';
const KEY = 'service-key-value';

function form(): FormData {
  const data = new FormData();
  data.set('lang', 'en');
  data.set('caseId', CASE_ID);
  return data;
}

async function destination(): Promise<string> {
  try {
    await requestSuggestion(form());
  } catch (error) {
    if (error instanceof RedirectSignal) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

let logged: unknown[][];

beforeEach(() => {
  state.role = 'ok';
  state.suggest = vi.fn(async () => ({ status: 'suggested' }));
  vi.stubEnv('MANDATE_CORPUS_DIR', '/srv/corpus');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', KEY);
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { logged.push(args); });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a suggestion that is not stored writes one "suggestion action failed:" line', () => {
  it.each([
    [{ status: 'needs_human', why: 'not_configured' }, 'needs_human not_configured'],
    [{ status: 'needs_human', why: 'provider_error', detail: 'http_error 429' }, 'needs_human provider_error (http_error 429)'],
    [{ status: 'needs_human', why: 'invalid_output' }, 'needs_human invalid_output'],
  ])('the assistant answers %o', async (result, cause) => {
    state.suggest = vi.fn(async () => result);
    expect(await destination()).toMatch(/\?ai=0$/);
    expect(logged).toEqual([[`suggestion action failed: ${cause}`]]);
  });

  it('there is nothing to suggest on: the line names the reason', async () => {
    state.suggest = vi.fn(async (input) => {
      (input as Input).onSkip?.('no_complaint_text');
      return null;
    });
    expect(await destination()).toMatch(/\?ai=0$/);
    expect(logged).toEqual([['suggestion action failed: nothing to suggest (no_complaint_text)']]);
  });

  it('the write fails: the line names the step, the HTTP status and the database code', async () => {
    state.suggest = vi.fn(async (input) => {
      (input as Input).onStage?.('store');
      throw new LinkError('db_failed', 'http 403, db 42501');
    });
    expect(await destination()).toMatch(/\?ai=0$/);
    expect(logged).toEqual([['suggestion action failed: at store: link db_failed (http 403, db 42501)']]);
  });

  it('an unknown error is named by its kind only: no message, case id or key', async () => {
    state.suggest = vi.fn(async (input) => {
      (input as Input).onStage?.('model');
      throw new Error(`prompt and answer text for case ${CASE_ID} with ${KEY}`);
    });
    expect(await destination()).toMatch(/\?ai=0$/);
    expect(logged).toEqual([['suggestion action failed: at model: unexpected Error']]);
    const all = JSON.stringify(logged);
    expect(all).not.toContain(CASE_ID);
    expect(all).not.toContain(KEY);
    expect(all).not.toContain('prompt and answer');
  });

  it('a role that may not ask', async () => {
    state.role = 'forbidden';
    expect(await destination()).toMatch(/\?error=1$/);
    expect(logged).toEqual([['suggestion action failed: staff forbidden']]);
  });

  it('a suggestion that was stored logs nothing', async () => {
    expect(await destination()).toMatch(/\?ai=1$/);
    expect(logged).toEqual([]);
  });
});
