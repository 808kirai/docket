import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { answerDeadline, deadlineExpiresAt } from '../rules';
import { laterAnswerDeadline, reminderInstant } from './schedule';
import type { OpenAnswerDeadline } from './types';

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const open = (startsOn: string, workingDays: number, holidays: string[]): OpenAnswerDeadline => ({
  id: 'd', startsOn, workingDays, lastDay: answerDeadline(startsOn, workingDays, holidays),
});

describe('reminderInstant', () => {
  // Served Tue 1 Dec 2026, 10 working days: last day Tue 15 Dec, expires 00:00 Nairobi on 16 Dec (21:00 UTC on the 15th).
  const dueAt = deadlineExpiresAt('2026-12-15');

  it('is a fraction of the way from 00:00 Nairobi on the day served to the expiry', () => {
    expect(dueAt).toBe('2026-12-15T21:00:00.000Z');
    // the window is 15 days: 21:00 UTC on 30 Nov (00:00 Nairobi on 1 Dec) to 21:00 UTC on 15 Dec
    expect(reminderInstant('2026-12-01', dueAt, 0.5)).toBe('2026-12-08T09:00:00.000Z');
    expect(reminderInstant('2026-12-01', dueAt, 0.9)).toBe('2026-12-14T09:00:00.000Z');
  });

  it('refuses a fraction that is not between 0 and 1, and a date that is not one', () => {
    for (const bad of [0, 1, -0.5, 1.5, Number.NaN]) expect(() => reminderInstant('2026-12-01', dueAt, bad)).toThrow(RangeError);
    expect(() => reminderInstant('not a date', dueAt, 0.5)).toThrow(RangeError);
  });

  it('P: lies strictly inside the window, and later fractions are later', () => {
    const day = fc.integer({ min: 0, max: 3000 }).map((n) => addDays('2026-01-01', n));
    fc.assert(fc.property(day, fc.integer({ min: 2, max: 60 }), fc.double({ min: 0.01, max: 0.49, noNaN: true }),
      fc.double({ min: 0.5, max: 0.99, noNaN: true }), (startsOn, days, low, high) => {
        const due = deadlineExpiresAt(addDays(startsOn, days));
        const start = Date.parse(`${startsOn}T00:00:00Z`) - 3 * 3_600_000;
        const a = Date.parse(reminderInstant(startsOn, due, low));
        const b = Date.parse(reminderInstant(startsOn, due, high));
        expect(a).toBeGreaterThan(start);
        expect(a).toBeLessThan(b);
        expect(b).toBeLessThan(Date.parse(due));
      }), { numRuns: 300 });
  });
});

describe('laterAnswerDeadline (R03: a new holiday can only move a deadline later)', () => {
  it('a holiday inside the period moves the last day one working day on', () => {
    const deadline = open('2026-12-01', 10, []);
    expect(deadline.lastDay).toBe('2026-12-15');
    expect(laterAnswerDeadline(deadline, ['2026-12-09'])).toBe('2026-12-16'); // Wed 9 Dec is a new holiday
  });

  it('a holiday on a weekend, or after the last day, changes nothing', () => {
    const deadline = open('2026-12-01', 10, []);
    expect(laterAnswerDeadline(deadline, ['2026-12-12'])).toBe('2026-12-15'); // a Saturday
    expect(laterAnswerDeadline(deadline, ['2026-12-25'])).toBe('2026-12-15');
  });

  it('never moves earlier, even if the stored day is later than the sum', () => {
    const deadline: OpenAnswerDeadline = { id: 'd', startsOn: '2026-12-01', workingDays: 10, lastDay: '2026-12-20' };
    expect(laterAnswerDeadline(deadline, [])).toBe('2026-12-20');
  });

  const day = fc.integer({ min: 0, max: 800 }).map((n) => addDays('2026-01-01', n));
  const holidays = fc.uniqueArray(day, { maxLength: 12 });

  it('P: never earlier than the stored day, and a bigger set of holidays is never earlier', () => {
    fc.assert(fc.property(day, fc.integer({ min: 1, max: 30 }), holidays, holidays, (startsOn, workingDays, first, more) => {
      const deadline = open(startsOn, workingDays, first);
      const withMore = laterAnswerDeadline(deadline, [...first, ...more]);
      expect(withMore >= deadline.lastDay).toBe(true);
      expect(laterAnswerDeadline(deadline, first)).toBe(deadline.lastDay); // nothing new: nothing moves
      // monotone: adding holidays to a set never gives an earlier day
      expect(answerDeadline(startsOn, workingDays, [...first, ...more]) >= answerDeadline(startsOn, workingDays, first)).toBe(true);
    }), { numRuns: 300 });
  });

  it('P: working it out again after the move changes nothing', () => {
    fc.assert(fc.property(day, fc.integer({ min: 1, max: 30 }), holidays, (startsOn, workingDays, all) => {
      const deadline = open(startsOn, workingDays, []);
      const moved = { ...deadline, lastDay: laterAnswerDeadline(deadline, all) };
      expect(laterAnswerDeadline(moved, all)).toBe(moved.lastDay);
    }), { numRuns: 300 });
  });
});
