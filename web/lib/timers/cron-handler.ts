// The hourly job's door: POST /api/cron/timers with "Authorization: Bearer <CRON_SECRET>".
// The scheduler (Supabase cron) keeps the secret in Supabase Vault; see db/README.md.
import { createHash, timingSafeEqual } from 'node:crypto';
import { runTimerJob, type JobResult } from './job';
import { TimerError, type TimerDb } from './types';

export interface CronDeps {
  /** process.env.CRON_SECRET. Missing means the door stays shut. */
  secret: string | undefined;
  makeDb: () => TimerDb;
  run?: (db: TimerDb) => Promise<JobResult>;
}

/** Compares two secrets without leaking where they differ, or how long the right one is. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export function createCronHandler({ secret, makeDb, run = (db) => runTimerJob(db) }: CronDeps) {
  return async function handle(request: Request): Promise<Response> {
    if (!secret) return reply(500, { ok: false, error: 'not_configured' });
    const header = request.headers.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!sameSecret(token, secret)) return reply(401, { ok: false, error: 'unauthorized' });
    try {
      const result = await run(makeDb());
      return reply(200, { ok: true, moved: result.moved, attempts: result.attempts, counts: result.counts });
    } catch (error) {
      return reply(500, { ok: false, error: error instanceof TimerError ? error.code : 'timer_failed' });
    }
  };
}
