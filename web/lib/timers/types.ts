// Timers (WP11): reminders, overdue answers, fee-note suggestions, the demo clock, holidays.
// The database does the once-only work (db/migrations/0009_timers.sql); this folder works out what
// needs the rules engine and hands the rest to it.

/** A public holiday, as the recompute needs it. `announcedOn` is null when no date is known yet. */
export interface Holiday {
  date: string;                 // 'YYYY-MM-DD', the day it falls on
  kind: 'fixed' | 'substitute' | 'gazetted';
  announcedOn: string | null;   // 'YYYY-MM-DD', the day it was announced (R03, R09)
}

/** An open or overdue deadline the recompute works out again (R03 for answers, R09 for fee notes). */
export interface RecomputeDeadline {
  id: string;
  kind: 'advocate_response' | 'fee_note_6d';
  status: 'open' | 'overdue';
  startsOn: string;             // 'YYYY-MM-DD': the day the notice was served, or the day of the order (R09)
  workingDays: number | null;   // the period the officer set (answers only)
  lastDay: string;              // 'YYYY-MM-DD', as stored now
}

/** What a run did. Counts only: never a name, a number or a text. */
export interface TimerCounts {
  remindersSent: number;
  remindersSkipped: number;
  overdue: number;
  feeSuggestions: number;
  errors: number;
  /** Missed instalments that reopened a settlement case (WP16). Present when the database reports it. */
  reopened?: number;
}

/** Everything the job needs from the database. A fake in tests, PostgREST in production. */
export interface TimerDb {
  /** Every public holiday, oldest date first. */
  holidays(): Promise<Holiday[]>;
  recomputeDeadlines(): Promise<RecomputeDeadline[]>;
  /**
   * True when it moved the deadline. With `newLastDay` null and `holiday` given, it only tells the officer
   * (an undated holiday that would change the deadline) and moves nothing.
   */
  moveDeadline(id: string, newLastDay: string | null, nowIso?: string, holiday?: string): Promise<boolean>;
  /** Says the recompute has finished for exactly these holidays. */
  finishHolidayRecompute(holidays: readonly Holiday[]): Promise<void>;
  /** Raises TimerError('recompute_needed') if the holidays changed since finishHolidayRecompute. */
  runTimers(fractions: readonly number[], nowIso?: string, instalmentGraceDays?: number): Promise<TimerCounts>;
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
