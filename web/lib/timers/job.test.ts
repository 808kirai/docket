import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { runTimerJob } from './job';
import { TimerError, type Holiday, type RecomputeDeadline, type TimerCounts, type TimerDb } from './types';

const COUNTS: TimerCounts = { remindersSent: 0, remindersSkipped: 0, overdue: 0, feeSuggestions: 0, errors: 0 };

/** A gazetted holiday announced before every deadline here, so it counts. */
const announced = (date: string): Holiday => ({ date, kind: 'gazetted', announcedOn: '2026-11-30' });

/** A TimerDb that remembers every call. `holidays` is what each read of the holidays returns, in turn. */
function fakeDb(input: {
  holidays: Holiday[][];
  deadlines?: RecomputeDeadline[];
  runTimers?: (attempt: number) => Promise<TimerCounts>;
  moveDeadline?: () => Promise<boolean>;
}) {
  const calls: string[] = [];
  const seen = { move: [] as unknown[][], finish: [] as unknown[][], run: [] as unknown[][] };
  let reads = 0;
  let runs = 0;
  const db: TimerDb = {
    async holidays() { calls.push('holidays'); return input.holidays[Math.min(reads++, input.holidays.length - 1)]!; },
    async recomputeDeadlines() { calls.push('recompute'); return input.deadlines ?? []; },
    async moveDeadline(id, day, now, holiday) {
      calls.push('move');
      seen.move.push([id, day, now, holiday]);
      return input.moveDeadline ? input.moveDeadline() : true;
    },
    async finishHolidayRecompute(holidays) { calls.push('finish'); seen.finish.push([...holidays]); },
    async runTimers(fractions, now) { calls.push('run'); seen.run.push([[...fractions], now]); runs += 1; return input.runTimers ? input.runTimers(runs) : COUNTS; },
  };
  return { db, calls, seen };
}

const deadline = (id: string, lastDay: string, status: 'open' | 'overdue' = 'open'): RecomputeDeadline =>
  ({ id, kind: 'advocate_response', status, startsOn: '2026-12-01', workingDays: 10, lastDay });

describe('runTimerJob', () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
  afterEach(() => spies.forEach((spy) => spy.mockClear()));

  it('works out the deadlines again, says it has finished, then runs the timers, in that order', async () => {
    const { db, calls } = fakeDb({ holidays: [[announced('2026-12-09')]], deadlines: [deadline('a', '2026-12-15'), deadline('b', '2026-12-15')] });
    const result = await runTimerJob(db);
    expect(calls).toEqual(['holidays', 'recompute', 'move', 'move', 'finish', 'run']);
    expect(result).toMatchObject({ moved: 2, attempts: 1 });
  });

  it('moves a deadline only when the new last day is later', async () => {
    const { db, seen } = fakeDb({
      holidays: [[announced('2026-12-09')]],
      deadlines: [deadline('later', '2026-12-15'), deadline('same', '2026-12-16'), deadline('ahead', '2026-12-30')],
    });
    await runTimerJob(db);
    expect(seen.move).toEqual([['later', '2026-12-16', undefined, undefined]]);
  });

  it('counts a deadline only if the database says it moved', async () => {
    const { db } = fakeDb({ holidays: [[announced('2026-12-09')]], deadlines: [deadline('a', '2026-12-15')], moveDeadline: async () => false });
    expect((await runTimerJob(db)).moved).toBe(0);
  });

  it('an overdue deadline is worked out again too: its last day is corrected, and its status is left to the database', async () => {
    const { db, seen } = fakeDb({ holidays: [[announced('2026-12-09')]], deadlines: [deadline('o', '2026-12-15', 'overdue')] });
    await runTimerJob(db);
    expect(seen.move).toEqual([['o', '2026-12-16', undefined, undefined]]);
  });

  it('an undated gazetted holiday that would change a deadline is passed to the database as an officer check, with no new date', async () => {
    const undated: Holiday = { date: '2026-12-09', kind: 'gazetted', announcedOn: null };
    const { db, seen } = fakeDb({ holidays: [[undated]], deadlines: [deadline('a', '2026-12-15')] });
    const result = await runTimerJob(db);
    expect(seen.move).toEqual([['a', null, undefined, '2026-12-09']]);
    expect(result.moved).toBe(0);
  });

  it('records the holidays it used, and passes the reminder fractions from APP_SETTINGS', async () => {
    const holidays = [announced('2026-12-09'), { date: '2026-12-25', kind: 'fixed', announcedOn: null } as Holiday];
    const { db, seen } = fakeDb({ holidays: [holidays] });
    await runTimerJob(db);
    expect(seen.finish).toEqual([holidays]);
    expect(seen.run).toEqual([[[...APP_SETTINGS.reminderAtFractions], undefined]]);
    expect(APP_SETTINGS.reminderAtFractions).toEqual([0.5, 0.9]);
  });

  it('passes a clock reading to the database only when it is given one', async () => {
    const { db, seen } = fakeDb({ holidays: [[announced('2026-12-09')]], deadlines: [deadline('a', '2026-12-15')] });
    await runTimerJob(db, { now: new Date('2026-12-20T09:00:00Z'), fractions: [0.25] });
    expect(seen.move).toEqual([['a', '2026-12-16', '2026-12-20T09:00:00.000Z', undefined]]);
    expect(seen.run).toEqual([[[0.25], '2026-12-20T09:00:00.000Z']]);
  });

  it('(b) if the recompute fails, the timers are not run: nothing is marked overdue on holidays that were not counted', async () => {
    const { db, calls } = fakeDb({
      holidays: [[announced('2026-12-09')]], deadlines: [deadline('a', '2026-12-15')],
      moveDeadline: async () => { throw new TimerError('timer_db_failed'); },
    });
    await expect(runTimerJob(db)).rejects.toMatchObject({ code: 'timer_db_failed' });
    expect(calls).not.toContain('finish');
    expect(calls).not.toContain('run');
  });

  it('(a) a holiday added during the run: it starts again with the new holidays, and moves the deadline further', async () => {
    const { db, calls, seen } = fakeDb({
      holidays: [[announced('2026-12-09')], [announced('2026-12-09'), announced('2026-12-10')]],
      deadlines: [deadline('a', '2026-12-15')],
      runTimers: async (attempt) => { if (attempt === 1) throw new TimerError('recompute_needed'); return COUNTS; },
    });
    const result = await runTimerJob(db);
    expect(result.attempts).toBe(2);
    expect(calls.filter((c) => c === 'run')).toHaveLength(2);
    expect(seen.finish).toEqual([[announced('2026-12-09')], [announced('2026-12-09'), announced('2026-12-10')]]);
    expect(seen.move.map((m) => m[1])).toEqual(['2026-12-16', '2026-12-17']);
  });

  it('gives up after maxAttempts, with a code and nothing more', async () => {
    const { db, calls } = fakeDb({ holidays: [[]], runTimers: async () => { throw new TimerError('recompute_needed'); } });
    await expect(runTimerJob(db, { maxAttempts: 3 })).rejects.toMatchObject({ code: 'holidays_kept_changing' });
    expect(calls.filter((c) => c === 'run')).toHaveLength(3);
  });

  it('does not retry any other failure', async () => {
    const { db, calls } = fakeDb({ holidays: [[]], runTimers: async () => { throw new TimerError('timer_db_failed'); } });
    await expect(runTimerJob(db)).rejects.toMatchObject({ code: 'timer_db_failed' });
    expect(calls.filter((c) => c === 'run')).toHaveLength(1);
  });

  it('writes nothing to the console', async () => {
    const { db } = fakeDb({ holidays: [[announced('2026-12-09')]], deadlines: [deadline('a', '2026-12-15')] });
    await runTimerJob(db);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
