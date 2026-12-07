import { describe, expect, it } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { runTimerJob } from './job';
import type { TimerCounts, TimerDb } from './types';

const COUNTS: TimerCounts = { remindersSent: 0, remindersSkipped: 0, overdue: 0, feeSuggestions: 0, errors: 0 };

describe('the job passes the instalment grace days from APP_SETTINGS to the database', () => {
  it('runTimers gets APP_SETTINGS.instalmentGraceDays on every run', async () => {
    const graces: Array<number | undefined> = [];
    const db: TimerDb = {
      async holidays() { return []; },
      async recomputeDeadlines() { return []; },
      async moveDeadline() { return false; },
      async finishHolidayRecompute() { return undefined; },
      async runTimers(_fractions, _now, grace) { graces.push(grace); return COUNTS; },
    };
    await runTimerJob(db);
    expect(graces).toEqual([APP_SETTINGS.instalmentGraceDays]);
  });
});
