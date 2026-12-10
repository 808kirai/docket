// The demo clock's control on the officer screens: the day choices, and the message to show after a move. Plain
// functions, so they can be tested without a page. The move itself is in app/(en)/staff/clock-actions.ts, and the
// database checks it again (skip_demo_clock: officers only, clock switched on, every skip in the audit log).
import type { MessageKey } from '../i18n';

/** Days the officer can move the clock forward. Demo settings, not a legal period. */
export const CLOCK_DAY_CHOICES = [1, 3, 15, 30] as const;

export type ClockStatus = 'done' | 'off' | 'days' | 'error' | 'timers_failed';
const STATUSES: readonly ClockStatus[] = ['done', 'off', 'days', 'error', 'timers_failed'];

/** The `clock` query value a move returns, or null for anything else (a page with no move to report). */
export function clockStatusOf(value: string | null | undefined): ClockStatus | null {
  return STATUSES.find((status) => status === value) ?? null;
}

const MESSAGE: Record<ClockStatus, MessageKey> = {
  done: 'officer.clock.done',
  off: 'officer.clock.off',
  days: 'officer.clock.days_invalid',
  error: 'officer.clock.error',
  timers_failed: 'officer.clock.timers_failed',
};

export const clockMessageKey = (status: ClockStatus): MessageKey => MESSAGE[status];
