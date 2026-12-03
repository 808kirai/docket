// The timer job. One run: work out every open or overdue answer and fee-note deadline again with the holidays
// now known (R03, R09), then let the database do the once-only part (reminders, overdue, suggestions).
import { APP_SETTINGS } from '../config/app-settings';
import { recomputeDeadline } from './schedule';
import { TimerError, type TimerCounts, type TimerDb } from './types';

export interface JobResult {
  moved: number;     // deadlines moved later by a counting holiday
  attempts: number;  // 1, unless a holiday changed during the run
  counts: TimerCounts;
}

interface Options {
  /** Left out in production: the database clock decides (and adds the demo offset). */
  now?: Date;
  /** Left out in production: APP_SETTINGS.reminderAtFractions. */
  fractions?: readonly number[];
  maxAttempts?: number;
}

/**
 * Why it is built in this order:
 * - The recompute comes first, and run_timers is only called once the recompute has finished for the holidays
 *   that exist. If the recompute throws, nothing below it runs, so no deadline is marked overdue on holidays
 *   that were not counted (the database refuses too: run_timers raises recompute_needed).
 * - If a holiday changes during the run, run_timers raises recompute_needed and the whole thing starts again
 *   with the new set, up to maxAttempts times.
 * - Nothing here logs. A failure is a TimerError with a code only.
 */
export async function runTimerJob(db: TimerDb, options: Options = {}): Promise<JobResult> {
  const fractions = options.fractions ?? APP_SETTINGS.reminderAtFractions;
  const maxAttempts = options.maxAttempts ?? 3;
  const nowIso = options.now?.toISOString();
  let moved = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const holidays = await db.holidays();
    for (const deadline of await db.recomputeDeadlines()) {
      const { lastDay, officerHolidays } = recomputeDeadline(deadline, holidays);
      if (lastDay > deadline.lastDay && await db.moveDeadline(deadline.id, lastDay, nowIso)) moved += 1;
      for (const holiday of officerHolidays) await db.moveDeadline(deadline.id, null, nowIso, holiday);
    }
    await db.finishHolidayRecompute(holidays);
    try {
      return { moved, attempts: attempt, counts: await db.runTimers(fractions, nowIso, APP_SETTINGS.instalmentGraceDays) };
    } catch (error) {
      if (!(error instanceof TimerError && error.code === 'recompute_needed')) throw error;
    }
  }
  throw new TimerError('holidays_kept_changing');
}
