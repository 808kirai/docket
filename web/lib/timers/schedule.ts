// The sums behind the timers. Plain functions; the database does the once-only work.
import { answerDeadline } from '../rules';
import { NAIROBI_UTC_OFFSET_HOURS } from '../rules/constants';
import type { OpenAnswerDeadline } from './types';

const HOUR_MS = 3_600_000;

/**
 * When a reminder is due: `fraction` of the way from 00:00 Nairobi on the day the notice was served to the
 * moment the answer period expires, in calendar time. An app setting, not law (APP_SETTINGS.reminderAtFractions).
 * `dueAt` is an ISO instant. The database does the same sum in run_timers; db/tests/timers.test.ts checks they agree.
 */
export function reminderInstant(startsOn: string, dueAt: string, fraction: number): string {
  if (!(fraction > 0 && fraction < 1)) throw new RangeError(`A reminder fraction is between 0 and 1: ${fraction}`);
  const start = Date.parse(`${startsOn}T00:00:00Z`) - NAIROBI_UTC_OFFSET_HOURS * HOUR_MS;
  const due = Date.parse(dueAt);
  if (Number.isNaN(start) || Number.isNaN(due)) throw new RangeError('Not a date');
  return new Date(start + (due - start) * fraction).toISOString();
}

/**
 * R03: when a holiday is added, the deadline is worked out again and can only move later. This is the new
 * last day: answerDeadline() with the holidays now known, or the stored one if that is not later.
 */
export function laterAnswerDeadline(deadline: OpenAnswerDeadline, holidays: readonly string[]): string {
  const worked = answerDeadline(deadline.startsOn, deadline.workingDays, holidays);
  return worked > deadline.lastDay ? worked : deadline.lastDay; // 'YYYY-MM-DD' compares as text
}
