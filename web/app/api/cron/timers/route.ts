import { createCronHandler } from '../../../../lib/timers/cron-handler';
import { createRestTimerDb } from '../../../../lib/timers/rest';
import { TimerError } from '../../../../lib/timers/types';

// Called by the scheduler (Supabase cron), never by a browser. It reads the clock and the database every time:
// it reads the request (its Authorization header), so the route is dynamic without `export const dynamic`.
export async function POST(request: Request): Promise<Response> {
  return createCronHandler({
    secret: process.env.CRON_SECRET,
    makeDb: () => {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!url || !serviceKey) throw new TimerError('not_configured');
      return createRestTimerDb({ url, serviceKey });
    },
  })(request);
}
