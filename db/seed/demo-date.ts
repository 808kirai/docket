// T, the demo day: every seeded date is counted from it (docs/plan.md, "Seed dates for the demo
// clock"). Some days break the demo script, so they are refused before anything is written.
import { DEFAULT_ADVOCATE_RESPONSE_DAYS, FEE_NOTE_DAYS } from '../../web/lib/rules/constants';
import { answerDeadline, feeNoteDeadline, isOverdue } from '../../web/lib/rules/index';
import { HOLIDAYS } from './data';

export const DEFAULT_DEMO_DATE = '2026-12-10';
/** Brian's notice is served this many days before T. */
export const NOTICE_DAYS_BEFORE = 10;
/** The demo script moves the clock this far, and both deadlines must have passed by then. */
export const DEMO_SKIP_DAYS = 15;

export const holidayDates: readonly string[] = HOLIDAYS.map((h) => h.date);

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** A Nairobi date and time as a UTC instant. Kenya is UTC+3 all year. */
export const nairobi = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`).toISOString();

export const brianServedOn = (demoDate: string) => addDays(demoDate, -NOTICE_DAYS_BEFORE);
export const brianLastDay = (demoDate: string) =>
  answerDeadline(brianServedOn(demoDate), DEFAULT_ADVOCATE_RESPONSE_DAYS.days, holidayDates);

/** Why this date can't be the demo day, or null if it can. */
export function demoDateProblem(demoDate: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(demoDate) || Number.isNaN(Date.parse(demoDate)) || addDays(demoDate, 0) !== demoDate) {
    return 'it is not a date like 2026-12-10';
  }
  const weekday = new Date(demoDate).getUTCDay();
  if (weekday === 0 || weekday === 6) return 'it is a weekend';
  if (holidayDates.includes(demoDate)) return 'it is a public holiday';

  const noon = (days: number) => nairobi(addDays(demoDate, days), '12:00');
  const feeNoteDay = feeNoteDeadline(demoDate, holidayDates);
  if (feeNoteDay !== addDays(demoDate, FEE_NOTE_DAYS)) {
    return `an order made that day has its fee-note deadline moved to ${feeNoteDay} by a holiday, after the +${DEMO_SKIP_DAYS} day step`;
  }
  if (isOverdue(noon(0), brianLastDay(demoDate))) return "Brian's answer period would already be over";
  if (!isOverdue(noon(DEMO_SKIP_DAYS), brianLastDay(demoDate))) {
    return `Brian's answer period would still be running at the +${DEMO_SKIP_DAYS} day step`;
  }
  return null;
}

/** Throws with the reason and the next date that works. */
export function assertDemoDate(demoDate: string): void {
  const problem = demoDateProblem(demoDate);
  if (problem === null) return;
  let hint = '';
  if (!Number.isNaN(Date.parse(demoDate))) {
    const start = new Date(demoDate).toISOString().slice(0, 10);
    const next = Array.from({ length: 60 }, (_, i) => addDays(start, i + 1)).find((d) => demoDateProblem(d) === null);
    if (next) hint = ` The next date that works is ${next}.`;
  }
  throw new RangeError(`${demoDate} can't be the demo day: ${problem}.${hint}`);
}
