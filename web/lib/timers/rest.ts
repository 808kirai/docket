// The production TimerDb: Supabase's REST API (PostgREST) over fetch, with the server key. No new dependency.
// It never logs, and a failure carries only a code: the database's own message may hold a name or a number.
import { TimerError, type Holiday, type RecomputeDeadline, type TimerCounts, type TimerDb } from './types';

interface Options {
  url: string;          // NEXT_PUBLIC_SUPABASE_URL
  serviceKey: string;   // SUPABASE_SERVICE_ROLE_KEY
  fetch?: typeof fetch;
}

const PAGE = 500;

export function createRestTimerDb({ url, serviceKey, fetch: fetchFn = fetch }: Options): TimerDb {
  const base = `${url.replace(/\/+$/, '')}/rest/v1/`;
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };

  async function call(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchFn(base + path, {
        method: init.method, headers, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    } catch {
      throw new TimerError('timer_db_failed');
    }
    if (!response.ok) {
      // Our own functions raise a bare code as the message. Anything else is not repeated.
      const body = await response.json().catch(() => null) as { message?: unknown } | null;
      throw new TimerError(body?.message === 'recompute_needed' ? 'recompute_needed' : 'timer_db_failed');
    }
    return response.json().catch(() => null);
  }

  const rpc = (name: string, body: Record<string, unknown>) => call(`rpc/${name}`, { method: 'POST', body });

  return {
    async holidays() {
      const rows = await call('public_holidays?select=date,kind,announced_on&order=date.asc', { method: 'GET' }) as
        { date: string; kind: Holiday['kind']; announced_on: string | null }[];
      return rows.map((row) => ({ date: row.date, kind: row.kind, announcedOn: row.announced_on ?? null }));
    },

    async recomputeDeadlines() {
      const all: RecomputeDeadline[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const rows = await call(
          'deadlines?select=id,kind,status,starts_on,working_days,last_day'
            + '&kind=in.(advocate_response,fee_note_6d)&status=in.(open,overdue)'
            + `&order=id.asc&limit=${PAGE}&offset=${offset}`,
          { method: 'GET' }) as {
            id: string; kind: RecomputeDeadline['kind']; status: RecomputeDeadline['status'];
            starts_on: string; working_days: number | null; last_day: string;
          }[];
        all.push(...rows.map((row) => ({
          id: row.id, kind: row.kind, status: row.status, startsOn: row.starts_on,
          workingDays: row.working_days, lastDay: row.last_day,
        })));
        if (rows.length < PAGE) return all;
      }
    },

    async moveDeadline(id, newLastDay, nowIso, holiday) {
      return await rpc('move_deadline', {
        p_deadline_id: id, p_new_last_day: newLastDay, p_now: nowIso ?? null, p_holiday: holiday ?? null,
      }) === true;
    },

    async finishHolidayRecompute(holidays) {
      await rpc('finish_holiday_recompute', {
        p_holidays: holidays.map((h) => ({ date: h.date, kind: h.kind, announced_on: h.announcedOn })),
      });
    },

    async runTimers(fractions, nowIso, instalmentGraceDays) {
      const row = await rpc('run_timers', {
        p_reminder_fractions: [...fractions], p_now: nowIso ?? null, p_instalment_grace_days: instalmentGraceDays ?? 0,
      }) as Record<string, number> | null;
      if (!row) throw new TimerError('timer_db_failed');
      const counts: TimerCounts = {
        remindersSent: Number(row.reminders_sent ?? 0), remindersSkipped: Number(row.reminders_skipped ?? 0),
        overdue: Number(row.overdue ?? 0), feeSuggestions: Number(row.fee_suggestions ?? 0), errors: Number(row.errors ?? 0),
      };
      if (row.reopened !== undefined) counts.reopened = Number(row.reopened);
      return counts;
    },
  };
}
