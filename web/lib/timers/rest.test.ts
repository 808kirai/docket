import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRestTimerDb } from './rest';
import { TimerError } from './types';

const URL_BASE = 'https://project.example.test/';
const KEY = 'service-key-for-the-test';

interface Seen { url: string; method: string; headers: Record<string, string>; body: unknown }
/** A fetch that answers from a list, in order, and remembers what it was asked. */
function fakeFetch(answers: Array<{ status?: number; json?: unknown } | Error>) {
  const seen: Seen[] = [];
  const fn = (async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    seen.push({ url, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const answer = answers.shift()!;
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.json ?? null), { status: answer.status ?? 200 });
  }) as unknown as typeof fetch;
  return { fn, seen };
}

describe('createRestTimerDb', () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
  afterEach(() => spies.forEach((spy) => spy.mockClear()));

  it('reads the holidays in date order, with the server key as both headers', async () => {
    const { fn, seen } = fakeFetch([{ json: [
      { date: '2026-12-12', kind: 'fixed', announced_on: null },
      { date: '2026-12-25', kind: 'gazetted', announced_on: '2026-11-30' },
    ] }]);
    const db = createRestTimerDb({ url: URL_BASE, serviceKey: KEY, fetch: fn });
    expect(await db.holidays()).toEqual([
      { date: '2026-12-12', kind: 'fixed', announcedOn: null },
      { date: '2026-12-25', kind: 'gazetted', announcedOn: '2026-11-30' },
    ]);
    expect(seen[0]).toMatchObject({
      url: 'https://project.example.test/rest/v1/public_holidays?select=date,kind,announced_on&order=date.asc', method: 'GET',
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    });
  });

  it('reads the open or overdue answers and fee notes, a page at a time, until a short page', async () => {
    const row = (i: number) => ({ id: `id-${i}`, kind: 'advocate_response', status: 'open', starts_on: '2026-12-01', working_days: 10, last_day: '2026-12-15' });
    const { fn, seen } = fakeFetch([{ json: Array.from({ length: 500 }, (_, i) => row(i)) }, { json: [row(500), row(501)] }]);
    const list = await createRestTimerDb({ url: URL_BASE, serviceKey: KEY, fetch: fn }).recomputeDeadlines();
    expect(list).toHaveLength(502);
    expect(list[0]).toEqual({ id: 'id-0', kind: 'advocate_response', status: 'open', startsOn: '2026-12-01', workingDays: 10, lastDay: '2026-12-15' });
    const select = 'select=id,kind,status,starts_on,working_days,last_day&kind=in.(advocate_response,fee_note_6d)&status=in.(open,overdue)&order=id.asc';
    expect(seen.map((s) => s.url)).toEqual([
      `https://project.example.test/rest/v1/deadlines?${select}&limit=500&offset=0`,
      `https://project.example.test/rest/v1/deadlines?${select}&limit=500&offset=500`,
    ]);
  });

  it('calls the three functions with named arguments', async () => {
    const { fn, seen } = fakeFetch([
      { json: true }, { json: null }, { json: { reminders_sent: 1, reminders_skipped: 2, overdue: 3, fee_suggestions: 4, errors: 0 } },
    ]);
    const db = createRestTimerDb({ url: URL_BASE, serviceKey: KEY, fetch: fn });
    expect(await db.moveDeadline('abc', '2026-12-16')).toBe(true);
    await db.finishHolidayRecompute([{ date: '2026-12-09', kind: 'gazetted', announcedOn: null }]);
    expect(await db.runTimers([0.5, 0.9], '2026-12-20T00:00:00.000Z'))
      .toEqual({ remindersSent: 1, remindersSkipped: 2, overdue: 3, feeSuggestions: 4, errors: 0 });
    expect(seen.map((s) => [s.method, s.url.split('/rest/v1/')[1], s.body])).toEqual([
      ['POST', 'rpc/move_deadline', { p_deadline_id: 'abc', p_new_last_day: '2026-12-16', p_now: null, p_holiday: null }],
      ['POST', 'rpc/finish_holiday_recompute', { p_holidays: [{ date: '2026-12-09', kind: 'gazetted', announced_on: null }] }],
      ['POST', 'rpc/run_timers', { p_reminder_fractions: [0.5, 0.9], p_now: '2026-12-20T00:00:00.000Z', p_instalment_grace_days: 0 }],
    ]);
  });

  it('says false when the database did not move the deadline', async () => {
    const { fn } = fakeFetch([{ json: false }]);
    expect(await createRestTimerDb({ url: URL_BASE, serviceKey: KEY, fetch: fn }).moveDeadline('abc', '2026-12-16')).toBe(false);
  });

  it('sends an officer check as a holiday with no new last day', async () => {
    const { fn, seen } = fakeFetch([{ json: false }]);
    await createRestTimerDb({ url: URL_BASE, serviceKey: KEY, fetch: fn }).moveDeadline('abc', null, undefined, '2026-12-09');
    expect(seen[0]!.body).toEqual({ p_deadline_id: 'abc', p_new_last_day: null, p_now: null, p_holiday: '2026-12-09' });
  });

  it('turns the database\'s recompute_needed into its own code, and every other failure into timer_db_failed', async () => {
    const { fn } = fakeFetch([
      { status: 400, json: { code: '55000', message: 'recompute_needed' } },
      { status: 500, json: { code: 'XX000', message: 'a name: Jane Otieno, a number: DEMO/0001' } },
      new Error('connect ECONNREFUSED with the key ' + KEY),
      { status: 502 },
    ]);
    const db = createRestTimerDb({ url: URL_BASE, serviceKey: KEY, fetch: fn });
    await expect(db.runTimers([0.5])).rejects.toMatchObject({ code: 'recompute_needed' });
    const failures: unknown[] = [];
    for (let i = 0; i < 3; i += 1) failures.push(await db.runTimers([0.5]).catch((e: unknown) => e));
    for (const failure of failures) {
      expect(failure).toBeInstanceOf(TimerError);
      expect((failure as TimerError).code).toBe('timer_db_failed');
      // nothing of the database's text, the network's text or the key is repeated
      expect((failure as TimerError).message).toBe('timer_db_failed');
      expect(String((failure as Error).stack)).not.toMatch(/Otieno|DEMO\/0001|ECONNREFUSED|service-key/);
    }
  });

  it('writes nothing to the console, key or no key', async () => {
    const { fn } = fakeFetch([{ json: [] }, { status: 500, json: { message: 'x' } }]);
    const db = createRestTimerDb({ url: URL_BASE, serviceKey: KEY, fetch: fn });
    await db.holidays();
    await db.runTimers([0.5]).catch(() => undefined);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
