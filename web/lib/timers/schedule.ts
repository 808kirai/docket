// The sums behind the timers. Plain functions; the database does the once-only work.
import { answerDeadline, feeNoteDeadline } from '../rules';
import { NAIROBI_UTC_OFFSET_HOURS } from '../rules/constants';
import type { Holiday, RecomputeDeadline } from './types';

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
 * The holiday dates that count against a deadline whose last day is `lastDay` (#47, R03 and R09):
 * fixed and substitute holidays always count; a gazetted one counts when it was announced on or before `lastDay`.
 * A gazetted holiday with no announcement date does not count yet (an officer checks it).
 */
export function countingDates(holidays: readonly Holiday[], lastDay: string): string[] {
  return holidays
    .filter((h) => h.kind !== 'gazetted' || (h.announcedOn !== null && h.announcedOn <= lastDay))
    .map((h) => h.date);
}

export interface Recomputed {
  lastDay: string;            // the last day now: the stored one, or a later one a counting holiday gives
  officerHolidays: string[];  // undated gazetted holidays that would change the deadline: an officer checks them
}

/**
 * R03 and R09: the deadline worked out again with the holidays that count. It can only move later. Holidays
 * are taken in turn: one that moves the last day can bring another into the count, so this repeats until
 * nothing moves. For an answer (R03) any counting holiday can move it. For a fee note (R09) only a counting
 * holiday on the last day moves it.
 */
export function recomputeDeadline(deadline: RecomputeDeadline, holidays: readonly Holiday[]): Recomputed {
  let last = deadline.lastDay; // 'YYYY-MM-DD' compares as text
  for (;;) {
    const counting = countingDates(holidays, last);
    let worked = last;
    if (deadline.kind === 'advocate_response') {
      if (deadline.workingDays === null) throw new RangeError('An answer deadline has a working-day period');
      worked = answerDeadline(deadline.startsOn, deadline.workingDays, counting);
    } else if (counting.includes(last)) {
      worked = feeNoteDeadline(deadline.startsOn, counting);
    }
    if (worked <= last) break;
    last = worked;
  }

  const officerHolidays = holidays
    .filter((h) => h.kind === 'gazetted' && h.announcedOn === null)
    .filter((h) => (deadline.kind === 'fee_note_6d'
      ? h.date === last
      : deadline.workingDays !== null && answerDeadline(deadline.startsOn, deadline.workingDays, [...countingDates(holidays, last), h.date]) > last))
    .map((h) => h.date);
  return { lastDay: last, officerHolidays };
}

/**
 * R03 and R09: the last day of a NEW deadline (call for an answer, or a fee-note order issued). It starts from the
 * last day with no holidays and works it out again with recomputeDeadline() until it stops moving, so a holiday
 * counts exactly as countingDates() says. `workingDays` is for an answer only (null for a fee note).
 * The database does the same sum in app.initial_last_day (0025); db/tests/deadline-dates.test.ts checks they agree.
 */
export function firstLastDay(kind: RecomputeDeadline['kind'], startsOn: string, workingDays: number | null, holidays: readonly Holiday[]): string {
  let base: string;
  if (kind === 'advocate_response') {
    if (workingDays === null) throw new RangeError('An answer deadline has a working-day period');
    base = answerDeadline(startsOn, workingDays, []);
  } else {
    base = feeNoteDeadline(startsOn, []);
  }
  return recomputeDeadline({ id: '', kind, status: 'open', startsOn, workingDays, lastDay: base }, holidays).lastDay;
}
