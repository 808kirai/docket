// The timer job's database, through the service key from the environment. The cron route and the demo clock's skip
// both build it here, so they make the same calls the same way.
import { createRestTimerDb } from './rest';
import { TimerError, type TimerDb } from './types';

export function serviceTimerDb(env: Record<string, string | undefined> = process.env): TimerDb {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new TimerError('not_configured');
  return createRestTimerDb({ url, serviceKey });
}
