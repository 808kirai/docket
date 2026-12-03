// The one now() for deadline logic (docs/plan.md, "Demo clock"). Times are UTC; the demo clock only adds whole days.

export interface DemoClock {
  enabled: boolean;
  offsetDays: number;
}

const DAY_MS = 86_400_000;

/** `realNow` plus the demo offset when the demo clock is on. The database does the same in app.clock_now(). */
export function effectiveNow(realNow: Date, clock: DemoClock): Date {
  return clock.enabled ? new Date(realNow.getTime() + clock.offsetDays * DAY_MS) : realNow;
}
