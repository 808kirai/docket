// The demo clock's move (skipClock). The guard and the REST client are faked; the timer code is real. A move
// reaches the database only for an officer, with DEMO_MODE=true and a whole number of days from 1 to 365.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

// The timer job that runs after a counted skip (lib/timers/after-skip.ts) is mocked here: these tests are about the
// clock move, and the job has its own tests (clock-timers.test.ts). No expected value in this file changed.
vi.mock('../../../lib/timers/job', () => ({ runTimerJob: vi.fn(async () => ({ moved: 0, attempts: 1, counts: {} })) }));
vi.mock('../../../lib/timers/service-db', () => ({ serviceTimerDb: vi.fn(() => ({})) }));

import { skipClock } from './clock-actions';

function form(fields: Record<string, string>): FormData {
  const out = new FormData();
  for (const [name, value] of Object.entries(fields)) out.set(name, value);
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

const OFFICER = { status: 'ok', userId: 'officer-1', role: 'officer' };

beforeEach(() => {
  guard.result = OFFICER;
  rest.rpc.mockReset();
  rest.rpc.mockResolvedValue(4);
  vi.stubEnv('DEMO_MODE', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the demo clock: a move reaches the database only in demo mode, for an officer, on whole days', () => {
  it('with DEMO_MODE off, nothing is moved and the page says the clock is not on', async () => {
    vi.stubEnv('DEMO_MODE', 'false');
    const to = await redirectOf(skipClock(form({ lang: 'en', back: '/staff/queue', days: '3' })));
    expect(to).toBe('/staff/queue?clock=off');
    expect(rest.rpc).not.toHaveBeenCalled();
  });

  it('with DEMO_MODE on, a valid move calls skip_demo_clock as the officer and says it is done', async () => {
    const to = await redirectOf(skipClock(form({ lang: 'en', back: '/staff/queue', days: '3' })));
    expect(rest.rpc).toHaveBeenCalledWith('skip_demo_clock', { p_days: 3 });
    expect(to).toBe('/staff/queue?clock=done');
  });

  it.each([['0'], ['366'], ['-1'], ['1.5'], [''], ['three'], ['1e3']])('refuses the day count %j with no database call', async (days) => {
    const to = await redirectOf(skipClock(form({ lang: 'en', back: '/staff/queue', days })));
    expect(to).toBe('/staff/queue?clock=days');
    expect(rest.rpc).not.toHaveBeenCalled();
  });

  it('someone who is not an officer is sent back with an error and nothing is moved', async () => {
    guard.result = { status: 'forbidden' };
    const to = await redirectOf(skipClock(form({ lang: 'en', back: '/staff/queue', days: '1' })));
    expect(to).toBe('/staff/queue?clock=error');
    expect(rest.rpc).not.toHaveBeenCalled();
  });

  it('a database failure is an error code, and the database message is not shown', async () => {
    rest.rpc.mockRejectedValue(new Error('demo_clock_disabled: secret detail'));
    const to = await redirectOf(skipClock(form({ lang: 'en', back: '/staff/queue', days: '1' })));
    expect(to).toBe('/staff/queue?clock=error');
    expect(to).not.toContain('secret');
  });

  it('a page that is not a staff page is never a redirect target', async () => {
    const to = await redirectOf(skipClock(form({ lang: 'en', back: 'https://example.test/steal', days: '1' })));
    expect(to.startsWith('/staff/queue?clock=')).toBe(true);
    expect(to).not.toContain('example.test');
  });

  it('the Kiswahili pages come back to the Kiswahili staff pages', async () => {
    const to = await redirectOf(skipClock(form({ lang: 'sw', back: '/sw/staff/cases/11111111-2222-3333-4444-555555555555', days: '15' })));
    expect(to).toBe('/sw/staff/cases/11111111-2222-3333-4444-555555555555?clock=done');
    expect(rest.rpc).toHaveBeenCalledWith('skip_demo_clock', { p_days: 15 });
  });
});
