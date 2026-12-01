// make timers: runs the timer job once against the hosted project, the way the hourly scheduler does
// (through its REST API, with the server key). Useful to check the setup, and to run it on demand.
// It prints counts only, never a name, a number or a key.
import { runTimerJob } from '../../web/lib/timers';
import { createRestTimerDb } from '../../web/lib/timers/rest';
import { loadEnv, requireEnv, runScript } from '../lib/hosted';

await runScript(async () => {
  loadEnv();
  const env = requireEnv('NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY');
  const result = await runTimerJob(createRestTimerDb({ url: env.NEXT_PUBLIC_SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY }));
  console.log(JSON.stringify({ moved: result.moved, attempts: result.attempts, ...result.counts }));
});
