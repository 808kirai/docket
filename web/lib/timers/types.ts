// Timers (WP11): reminders, overdue answers, fee-note suggestions, the demo clock.
// The database does the once-only work (db/migrations/0009_timers.sql); this folder works out what
// needs the rules engine and hands the rest to it.

/** An open advocate_response deadline, as the recompute needs it (R03). */
export interface OpenAnswerDeadline {
  id: string;
  startsOn: string;     // 'YYYY-MM-DD', the day the notice was served
  workingDays: number;  // the period the officer set
  lastDay: string;      // 'YYYY-MM-DD', as stored now
}

/** What a run did. Counts only: never a name, a number or a text. */
export interface TimerCounts {
  remindersSent: number;
  remindersSkipped: number;
  overdue: number;
  feeSuggestions: number;
  errors: number;
}

/** Everything the job needs from the database. A fake in tests, PostgREST in production. */
export interface TimerDb {
  /** Every public holiday, 'YYYY-MM-DD', oldest first. */
  holidays(): Promise<string[]>;
  openAnswerDeadlines(): Promise<OpenAnswerDeadline[]>;
  /** True when it moved. The database only moves an open deadline, and only later. */
  moveDeadline(id: string, newLastDay: string, nowIso?: string): Promise<boolean>;
  /** Says the recompute has finished for exactly these holidays. */
  finishHolidayRecompute(holidays: readonly string[]): Promise<void>;
  /** Raises TimerError('recompute_needed') if the holidays changed since finishHolidayRecompute. */
  runTimers(fractions: readonly number[], nowIso?: string): Promise<TimerCounts>;
}

export type TimerErrorCode =
  | 'recompute_needed' | 'holidays_kept_changing' | 'timer_db_failed' | 'not_configured'
  | 'demo_mode_off' | 'demo_clock_days';

/** A refusal with a code to translate. The message never carries a name, a number or the database's text. */
export class TimerError extends Error {
  constructor(readonly code: TimerErrorCode) {
    super(code);
    this.name = 'TimerError';
  }
}
