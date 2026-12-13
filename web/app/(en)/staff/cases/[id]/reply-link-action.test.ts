// The officer's reply link: who may make it, when, and what the page is given back. The staff check, the database,
// the link maker and the service client are faked. No token is printed or logged by the action.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CASE_ID = '22222222-2222-4222-8222-222222222222';
const ADVOCATE_ID = '33333333-3333-4333-8333-333333333333';
const SERVICE_KEY = 'service-key-value';
const SECRET = 'secret-value';

const state = vi.hoisted(() => ({
  role: 'ok' as 'ok' | 'forbidden',
  caseRow: { id: '22222222-2222-4222-8222-222222222222', status: 'awaiting_advocate', advocate_id: '33333333-3333-4333-8333-333333333333' } as Record<string, unknown> | null,
  officerSelects: [] as string[],
  createCalls: [] as { serviceKey: string }[],
  issued: [] as { rest: unknown; config: unknown; target: unknown }[],
  issueFails: false,
  serviceClient: { tag: 'service' },
  officerClient: {
    select: async (table: string, query: string) => {
      state.officerSelects.push(`${table} ${query}`);
      return state.caseRow ? [state.caseRow] : [];
    },
  } as { select: (table: string, query: string) => Promise<Record<string, unknown>[]> },
  staffLang: [] as string[],
}));

vi.mock('../../../../../lib/staff/require', () => ({
  requireStaff: async (lang: string) => {
    state.staffLang.push(lang);
    return state.role === 'ok' ? { status: 'ok', userId: 'u1', role: 'officer' } : { status: 'forbidden' };
  },
}));
vi.mock('../../../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: async () => state.officerClient,
}));
vi.mock('../../../../../lib/advocate-link/rest', () => ({
  createRest: (options: { serviceKey: string }) => {
    state.createCalls.push({ serviceKey: options.serviceKey });
    return state.serviceClient;
  },
}));
vi.mock('../../../../../lib/advocate-link/link', () => ({
  issueLink: async (rest: unknown, config: unknown, target: unknown) => {
    state.issued.push({ rest, config, target });
    if (state.issueFails) throw new Error('insert refused');
    return { token: 'tok-abc123', expiresAt: new Date('2026-12-20T00:00:00Z') };
  },
}));

import { makeReplyLink, type ReplyLinkState } from './reply-link-action';

const START: ReplyLinkState = { status: 'idle' };

function form(caseId: string = CASE_ID, lang = 'en'): FormData {
  const data = new FormData();
  data.set('lang', lang);
  data.set('caseId', caseId);
  return data;
}

beforeEach(() => {
  state.role = 'ok';
  state.caseRow = { id: CASE_ID, status: 'awaiting_advocate', advocate_id: ADVOCATE_ID };
  state.officerSelects = [];
  state.createCalls = [];
  state.issued = [];
  state.issueFails = false;
  state.staffLang = [];
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
  vi.stubEnv('MAGIC_LINK_SECRET', SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the officer makes the advocate\'s reply link', () => {
  it('a role that may not work the case gets a refusal, and no link is made', async () => {
    state.role = 'forbidden';
    const result = await makeReplyLink(START, form());
    expect(result).toEqual({ status: 'refused', code: 'forbidden' });
    expect(state.issued).toHaveLength(0);
    expect(state.officerSelects).toHaveLength(0);
  });

  it('a case that is not awaiting the advocate gets a refusal, and no link is made', async () => {
    state.caseRow = { id: CASE_ID, status: 'advocate_responded', advocate_id: ADVOCATE_ID };
    expect(await makeReplyLink(START, form())).toEqual({ status: 'refused', code: 'wrong_status' });
    expect(state.issued).toHaveLength(0);
  });

  it('a case with no advocate linked gets a refusal, and no link is made', async () => {
    state.caseRow = { id: CASE_ID, status: 'awaiting_advocate', advocate_id: null };
    expect(await makeReplyLink(START, form())).toEqual({ status: 'refused', code: 'no_advocate' });
    expect(state.issued).toHaveLength(0);
  });

  it('an id that is not an id, or a case the officer cannot see, gets no_case and no read or write', async () => {
    expect(await makeReplyLink(START, form("x'; drop"))).toEqual({ status: 'refused', code: 'no_case' });
    expect(state.officerSelects).toHaveLength(0);
    state.caseRow = null;
    expect(await makeReplyLink(START, form())).toEqual({ status: 'refused', code: 'no_case' });
    expect(state.issued).toHaveLength(0);
  });

  it('a case awaiting the advocate gets a link: the page is given the path only, and the write uses the service key', async () => {
    const result = await makeReplyLink(START, form());
    expect(result).toEqual({ status: 'made', path: '/respond/tok-abc123' });
    expect(state.createCalls).toEqual([{ serviceKey: SERVICE_KEY }]);
    expect(state.issued).toHaveLength(1);
    expect(state.issued[0]!.rest).toBe(state.serviceClient);
    expect(state.issued[0]!.config).toEqual({ secret: SECRET });
    // The officer who asked is passed on, so the link and its audit row name them (0024).
    expect(state.issued[0]!.target).toEqual({ caseId: CASE_ID, advocateId: ADVOCATE_ID, createdBy: 'u1' });
  });

  it('the officer\'s own session only reads the case; it is never the client that writes the link', async () => {
    await makeReplyLink(START, form());
    expect(state.officerSelects).toEqual([`cases select=id,status,advocate_id&id=eq.${CASE_ID}&limit=1`]);
    expect(state.issued[0]!.rest).not.toBe(state.officerClient);
  });

  it('a Kiswahili page asks for the sign-in in Kiswahili', async () => {
    await makeReplyLink(START, form(CASE_ID, 'sw'));
    expect(state.staffLang).toEqual(['sw']);
  });

  it('a failed write gets a failed state, and the log line has no token, key or secret', async () => {
    state.issueFails = true;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await makeReplyLink(START, form())).toEqual({ status: 'failed' });
    const logged = errors.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(logged).toMatch(/reply link failed/);
    expect(logged).not.toContain(SERVICE_KEY);
    expect(logged).not.toContain(SECRET);
    expect(logged).not.toContain('tok-abc123');
  });

  it('a missing secret gets a failed state, and no link is made', async () => {
    vi.stubEnv('MAGIC_LINK_SECRET', '');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await makeReplyLink(START, form())).toEqual({ status: 'failed' });
    expect(state.issued).toHaveLength(0);
    expect(errors.mock.calls.map((call) => call.join(' ')).join('\n')).not.toContain(SECRET);
  });

  it('the page is given nothing but the path', async () => {
    const result = await makeReplyLink(START, form());
    const text = JSON.stringify(result);
    expect(text).not.toContain(SERVICE_KEY);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(ADVOCATE_ID);
  });
});
