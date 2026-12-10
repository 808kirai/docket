import { createCronHandler } from '../../../../lib/timers/cron-handler';
import { serviceTimerDb } from '../../../../lib/timers/service-db';

// Called by the scheduler (Supabase cron), never by a browser. It reads the clock and the database every time:
// it reads the request (its Authorization header), so the route is dynamic without `export const dynamic`.
export async function POST(request: Request): Promise<Response> {
  return createCronHandler({
    secret: process.env.CRON_SECRET,
    makeDb: () => serviceTimerDb(process.env),
  })(request);
}
