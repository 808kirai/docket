// A TimerDb (web/lib/timers) that talks to the test database as the server key, inside the test's own
// transaction. Production uses PostgREST (web/lib/timers/rest.ts); this runs the same job against the same functions.
import { TimerError, type OpenAnswerDeadline, type TimerCounts, type TimerDb } from '../../web/lib/timers';
import { become, SERVER, type TestDb } from './harness';

interface Hooks {
  /** Runs once, just before the first run_timers: a holiday added at the worst moment. */
  beforeFirstRun?: () => Promise<void>;
  /** Make every moveDeadline fail. */
  failMove?: boolean;
}

export function sqlTimerDb(db: TestDb, hooks: Hooks = {}): TimerDb {
  let ran = false;
  /** One call as the server. A savepoint lets the job carry on after a refused call, as separate requests would. */
  async function asServer<T>(work: () => Promise<T>): Promise<T> {
    await db.run('savepoint timer_call');
    try {
      await become(db, SERVER);
      const result = await work();
      await db.run('reset role');
      await db.run('release savepoint timer_call');
      return result;
    } catch (error) {
      await db.run('rollback to savepoint timer_call');
      await db.run('reset role');
      throw error;
    }
  }
  const dates = (list: readonly string[]) => `{${list.join(',')}}`;

  return {
    holidays: () => asServer(async () =>
      (await db.query<{ date: string }>('select date::text as date from public.public_holidays order by date')).map((r) => r.date)),

    openAnswerDeadlines: () => asServer(async () =>
      (await db.query<{ id: string; starts_on: string; working_days: number; last_day: string }>(
        `select id, starts_on::text, working_days, last_day::text from public.deadlines
         where kind = 'advocate_response' and status = 'open' order by id`))
        .map((r): OpenAnswerDeadline => ({ id: r.id, startsOn: r.starts_on, workingDays: r.working_days, lastDay: r.last_day }))),

    moveDeadline: (id, newLastDay, nowIso) => asServer(async () => {
      if (hooks.failMove) throw new TimerError('timer_db_failed');
      return (await db.query<{ moved: boolean }>('select public.move_deadline($1, $2::date, $3::timestamptz) as moved', [id, newLastDay, nowIso ?? null]))[0]!.moved;
    }),

    finishHolidayRecompute: (holidays) => asServer(async () => {
      await db.query('select public.finish_holiday_recompute($1::date[])', [dates(holidays)]);
    }),

    runTimers: async (fractions, nowIso) => {
      if (!ran) { ran = true; await hooks.beforeFirstRun?.(); }
      return asServer(async () => {
        try {
          const row = (await db.query<{ r: Record<string, number> }>(
            'select public.run_timers($1::numeric[], $2::timestamptz) as r', [`{${fractions.join(',')}}`, nowIso ?? null]))[0]!.r;
          const counts: TimerCounts = {
            remindersSent: row.reminders_sent!, remindersSkipped: row.reminders_skipped!, overdue: row.overdue!,
            feeSuggestions: row.fee_suggestions!, errors: row.errors!,
          };
          return counts;
        } catch (error) {
          if ((error as { message?: string }).message === 'recompute_needed') throw new TimerError('recompute_needed');
          throw error;
        }
      });
    },
  };
}
