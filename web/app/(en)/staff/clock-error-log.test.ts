// What a failed demo clock move says, and what it logs. Same fakes as clock-actions.test.ts (the guard, the REST client
// and the timer job are faked; the move code is real). The existing file is not changed by this one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseRefusal } from '../../../lib/advocate-link/rest';
import { LinkError } from '../../../lib/advocate-link/errors';

class RedirectSignal extends Error {
  constructor(readonly to: string) { super('NEXT_REDIRECT'); }
}

vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new RedirectSignal(to); },
}));

const guard = vi.hoisted(() => ({ result: null as null | Record<string, unknown> }));
vi.mock('../../../lib/staff/require', () => ({
  requireStaff: vi.fn(async () => guard.result),
}));

const rest = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../../lib/officer/server', () => ({
  OFFICER_ROLES: ['officer', 'senior_officer'],
  officerRest: vi.fn(async () => rest),
}));

const job = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../../../lib/timers/job', () => ({ runTimerJob: job.run }));
vi.mock('../../../lib/timers/service-db', () => ({ serviceTimerDb: vi.fn(() => ({})) }));

import { skipClock } from './clock-actions';

const CASE_ID = '11111111-2222-3333-4444-555555555555';

function form(back = `/staff/cases/${CASE_ID}`): FormData {
  const out = new FormData();
  for (const [name, value] of Object.entries({ lang: 'en', back, days: '3' })) out.set(name, value);
  return out;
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

let logged: unknown[][];

beforeEach(() => {
  guard.result = { status: 'ok', userId: 'officer-1', role: 'officer' };
  rest.rpc.mockReset();
  rest.rpc.mockResolvedValue(4);
  job.run.mockReset();
  job.run.mockResolvedValue({ moved: 0, attempts: 1, counts: {} });
  vi.stubEnv('DEMO_MODE', 'true');
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { logged.push(args); });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a demo clock move that is not made writes one "clock action failed:" line', () => {
  it('the database has the clock switched off: the page says the clock is not on', async () => {
    rest.rpc.mockRejectedValue(new DatabaseRefusal('demo_clock_disabled'));
    expect(await redirectOf(skipClock(form()))).toBe(`/staff/cases/${CASE_ID}?clock=off`);
    expect(logged).toEqual([['clock action failed: refused demo_clock_disabled']]);
  });

  it('the database refuses the officer', async () => {
    rest.rpc.mockRejectedValue(new DatabaseRefusal('actor_not_allowed'));
    expect(await redirectOf(skipClock(form()))).toBe(`/staff/cases/${CASE_ID}?clock=error`);
    expect(logged).toEqual([['clock action failed: refused actor_not_allowed']]);
  });

  it('the database call fails: the line carries the HTTP status and the database code', async () => {
    rest.rpc.mockRejectedValue(new LinkError('db_failed', 'http 400, db 21000'));
    expect(await redirectOf(skipClock(form()))).toBe(`/staff/cases/${CASE_ID}?clock=error`);
    expect(logged).toEqual([['clock action failed: link db_failed (http 400, db 21000)']]);
  });

  it('DEMO_MODE is off', async () => {
    vi.stubEnv('DEMO_MODE', 'false');
    expect(await redirectOf(skipClock(form()))).toBe(`/staff/cases/${CASE_ID}?clock=off`);
    expect(logged).toEqual([['clock action failed: timer demo_mode_off']]);
  });

  it('an unknown error is named by its kind only: no message, value or id', async () => {
    rest.rpc.mockRejectedValue(new TypeError(`secret detail for case ${CASE_ID}`));
    expect(await redirectOf(skipClock(form()))).toBe(`/staff/cases/${CASE_ID}?clock=error`);
    expect(logged).toEqual([['clock action failed: unexpected TypeError']]);
    expect(JSON.stringify(logged)).not.toContain('secret detail');
    expect(JSON.stringify(logged)).not.toContain(CASE_ID);
  });

  it('a signed-in user who is not an officer', async () => {
    guard.result = { status: 'forbidden', userId: 'x', role: 'advocate' };
    expect(await redirectOf(skipClock(form('/staff/queue')))).toBe('/staff/queue?clock=error');
    expect(logged).toEqual([['clock action failed: staff forbidden']]);
    expect(rest.rpc).not.toHaveBeenCalled();
  });

  it('the clock moved but the timer job failed', async () => {
    job.run.mockRejectedValue(new LinkError('db_failed', 'network'));
    expect(await redirectOf(skipClock(form('/staff/queue')))).toBe('/staff/queue?clock=timers_failed');
    expect(logged).toEqual([['clock action failed: moved, but the timer job did not run: link db_failed (network)']]);
  });

  it('a move that works logs nothing', async () => {
    expect(await redirectOf(skipClock(form('/staff/queue')))).toBe('/staff/queue?clock=done');
    expect(logged).toEqual([]);
  });
});
