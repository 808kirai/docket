// After a demo clock skip, the timer job runs once, so the effects of the skipped days show at once (the cron route
// runs the same job every hour). Only in DEMO_MODE, and only after a skip that counted. A failed job is reported as
// 'timers_failed'; the clock move itself still counts.
export interface AfterSkipInput {
  demoMode: boolean;
  /** True only when the skip succeeded. */
  skipped: boolean;
  /** The timer job, with its database. Called once at most. */
  run: () => Promise<unknown>;
}

export async function timersAfterSkip({ demoMode, skipped, run }: AfterSkipInput): Promise<'timers_failed' | null> {
  if (!demoMode || !skipped) return null;
  try {
    await run();
    return null;
  } catch {
    return 'timers_failed';
  }
}
