// A TimerDb (web/lib/timers) that talks to the test database as the server key, inside the test's own
// transaction. Production uses PostgREST (web/lib/timers/rest.ts); this runs the same job against the same functions.
import { TimerError, type Holiday, type RecomputeDeadline, type TimerCounts, type TimerDb } from '../../web/lib/timers';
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

  return {
    holidays: () => asServer(async () =>
      (await db.query<{ date: string; kind: Holiday['kind']; announced_on: string | null }>(
        'select date::text as date, kind::text as kind, announced_on::text as announced_on from public.public_holidays order by date'))
        .map((r): Holiday => ({ date: r.date, kind: r.kind, announcedOn: r.announced_on }))),

    recomputeDeadlines: () => asServer(async () =>
      (await db.query<{ id: string; kind: RecomputeDeadline['kind']; status: RecomputeDeadline['status']; starts_on: string; working_days: number | null; last_day: string }>(
        `select id, kind::text as kind, status::text as status, starts_on::text, working_days, last_day::text from public.deadlines
         where kind in ('advocate_response', 'fee_note_6d') and status in ('open', 'overdue') order by id`))
        .map((r): RecomputeDeadline => ({
          id: r.id, kind: r.kind, status: r.status, startsOn: r.starts_on, workingDays: r.working_days, lastDay: r.last_day,
        }))),

    moveDeadline: (id, newLastDay, nowIso, holiday) => asServer(async () => {
      if (hooks.failMove) throw new TimerError('timer_db_failed');
      return (await db.query<{ moved: boolean }>(
        'select public.move_deadline($1, $2::date, $3::timestamptz, $4::date) as moved', [id, newLastDay, nowIso ?? null, holiday ?? null]))[0]!.moved;
    }),

    finishHolidayRecompute: (holidays) => asServer(async () => {
      await db.query('select public.finish_holiday_recompute($1::jsonb)', [JSON.stringify(holidays.map((h) => ({
        date: h.date, kind: h.kind, announced_on: h.announcedOn,
      })))]);
    }),

    runTimers: async (fractions, nowIso, instalmentGraceDays) => {
      if (!ran) { ran = true; await hooks.beforeFirstRun?.(); }
      return asServer(async () => {
        try {
          const row = (await db.query<{ r: Record<string, number> }>(
            'select public.run_timers($1::numeric[], $2::timestamptz, $3::integer) as r', [`{${fractions.join(',')}}`, nowIso ?? null, instalmentGraceDays ?? 0]))[0]!.r;
          const counts: TimerCounts = {
            remindersSent: row.reminders_sent!, remindersSkipped: row.reminders_skipped!, overdue: row.overdue!,
            feeSuggestions: row.fee_suggestions!, errors: row.errors!, reopened: row.reopened,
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
