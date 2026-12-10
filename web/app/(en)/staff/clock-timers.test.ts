// The demo clock's skip, and the timer job after it: called exactly once after a counted skip in demo mode; never
// when the skip fails or demo mode is off; a failing job shows a line and the clock move still counts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../../../lib/timers/service-db', () => ({ serviceTimerDb: vi.fn(() => ({ fake: true })) }));

import { skipClock } from './clock-actions';

const BACK = '/staff/queue';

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

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DEMO_MODE', 'true');
  guard.result = { status: 'ok', userId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', role: 'officer' };
  rest.rpc.mockResolvedValue(1);
  job.run.mockResolvedValue({ moved: 0, attempts: 1, counts: {} });
});

describe('the timer job after a demo clock skip', () => {
  it('in demo mode, a counted skip runs the job exactly once, and the page says the clock moved', async () => {
    expect(await redirectOf(skipClock(form({ lang: 'en', back: BACK, days: '3' })))).toBe(`${BACK}?clock=done`);
    expect(rest.rpc).toHaveBeenCalledTimes(1);
    expect(job.run).toHaveBeenCalledTimes(1);
  });

  it('a skip that fails does not run the job', async () => {
    rest.rpc.mockRejectedValue(new Error('demo_clock_disabled'));
    expect(await redirectOf(skipClock(form({ lang: 'en', back: BACK, days: '3' })))).toBe(`${BACK}?clock=error`);
    expect(job.run).not.toHaveBeenCalled();
  });

  it('with demo mode off, nothing runs: the skip is refused and the job is not called', async () => {
    vi.stubEnv('DEMO_MODE', 'false');
    expect(await redirectOf(skipClock(form({ lang: 'en', back: BACK, days: '3' })))).toBe(`${BACK}?clock=off`);
    expect(job.run).not.toHaveBeenCalled();
    expect(rest.rpc).not.toHaveBeenCalled();
  });

  it('a failing job shows the timers line, and the clock move still counts: the skip was made once and not undone', async () => {
    job.run.mockRejectedValue(new Error('timer_db_failed with a database text'));
    const to = await redirectOf(skipClock(form({ lang: 'en', back: BACK, days: '3' })));
    expect(to).toBe(`${BACK}?clock=timers_failed`);
    expect(rest.rpc).toHaveBeenCalledTimes(1);
    expect(to).not.toContain('database');
  });
});
