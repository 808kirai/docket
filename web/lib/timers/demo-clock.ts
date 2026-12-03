// The demo clock (docs/plan.md, "Demo clock"). The database holds the offset (timer_state) and refuses a
// skip unless the demo seed switched the clock on; this is the second lock, in the server: nothing skips
// unless DEMO_MODE=true.
import { APP_SETTINGS } from '../config/app-settings';
import { TimerError } from './types';

export const MAX_DEMO_SKIP_DAYS = 365; // the same limit as the database's

export const isDemoMode = (env: Record<string, string | undefined> = process.env): boolean => env.DEMO_MODE === 'true';

/**
 * Moves the demo clock forward by `days` and returns the new offset. `skip` is the officer's own call
 * (rpc skip_demo_clock): the database checks that they are an officer and that the clock is on, and writes
 * the skip to the audit log.
 */
export async function skipDemoClock(input: {
  days: number;
  demoMode: boolean;
  skip: (days: number) => Promise<number>;
}): Promise<number> {
  if (APP_SETTINGS.demoClockRequiresDemoMode && !input.demoMode) throw new TimerError('demo_mode_off');
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > MAX_DEMO_SKIP_DAYS) throw new TimerError('demo_clock_days');
  return input.skip(input.days);
}
