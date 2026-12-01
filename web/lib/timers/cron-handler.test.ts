import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCronHandler } from './cron-handler';
import { TimerError, type TimerDb } from './types';

const SECRET = 'a-long-secret-for-the-test';
const db = {} as TimerDb;
const RESULT = { moved: 1, attempts: 1, counts: { remindersSent: 1, remindersSkipped: 0, overdue: 0, feeSuggestions: 0, errors: 0 } };
const post = (authorization?: string) =>
  new Request('https://app.example.test/api/cron/timers', { method: 'POST', ...(authorization === undefined ? {} : { headers: { authorization } }) });

describe('the cron door', () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
  afterEach(() => spies.forEach((spy) => spy.mockClear()));

  it('runs the job for the right secret, and returns counts only', async () => {
    const run = vi.fn(async () => RESULT);
    const response = await createCronHandler({ secret: SECRET, makeDb: () => db, run })(post(`Bearer ${SECRET}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ...RESULT });
    expect(run).toHaveBeenCalledWith(db);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses every other header, and never runs or opens the database', async () => {
    const run = vi.fn(async () => RESULT);
    const makeDb = vi.fn(() => db);
    const handler = createCronHandler({ secret: SECRET, makeDb, run });
    for (const header of [undefined, '', 'Bearer ', 'Bearer wrong', SECRET, `Basic ${SECRET}`, `bearer ${SECRET}`, `Bearer ${SECRET}x`, `Bearer ${SECRET.slice(1)}`]) {
      const response = await handler(post(header));
      expect(response.status, String(header)).toBe(401);
      expect(await response.json()).toEqual({ ok: false, error: 'unauthorized' });
    }
    expect(run).not.toHaveBeenCalled();
    expect(makeDb).not.toHaveBeenCalled();
  });

  it('stays shut when no secret is set, even for an empty one', async () => {
    const run = vi.fn(async () => RESULT);
    for (const secret of [undefined, '']) {
      const response = await createCronHandler({ secret, makeDb: () => db, run })(post('Bearer '));
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ ok: false, error: 'not_configured' });
    }
    expect(run).not.toHaveBeenCalled();
  });

  it('answers a failure with its code only', async () => {
    const coded = await createCronHandler({ secret: SECRET, makeDb: () => db, run: async () => { throw new TimerError('holidays_kept_changing'); } })(post(`Bearer ${SECRET}`));
    expect(coded.status).toBe(500);
    expect(await coded.json()).toEqual({ ok: false, error: 'holidays_kept_changing' });
    const other = await createCronHandler({ secret: SECRET, makeDb: () => db, run: async () => { throw new Error('boom: Jane Otieno ' + SECRET); } })(post(`Bearer ${SECRET}`));
    expect(other.status).toBe(500);
    expect(JSON.stringify(await other.json())).toBe('{"ok":false,"error":"timer_failed"}');
  });

  it('a database that is not configured is a code too', async () => {
    const response = await createCronHandler({ secret: SECRET, makeDb: () => { throw new TimerError('not_configured'); } })(post(`Bearer ${SECRET}`));
    expect(await response.json()).toEqual({ ok: false, error: 'not_configured' });
  });

  it('writes nothing to the console', async () => {
    const handler = createCronHandler({ secret: SECRET, makeDb: () => db, run: async () => { throw new Error('boom'); } });
    await handler(post(`Bearer ${SECRET}`));
    await handler(post('Bearer wrong'));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
