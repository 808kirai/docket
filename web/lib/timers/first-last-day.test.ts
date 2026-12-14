import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { answerDeadline, feeNoteDeadline } from '../rules';
import { countingDates, firstLastDay, recomputeDeadline } from './schedule';
import type { Holiday, RecomputeDeadline } from './types';

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const fixed = (date: string): Holiday => ({ date, kind: 'fixed', announcedOn: null });
const substitute = (date: string): Holiday => ({ date, kind: 'substitute', announcedOn: null });
const undated = (date: string): Holiday => ({ date, kind: 'gazetted', announcedOn: null });

describe('firstLastDay (R03, R09: the last day of a new deadline counts the holidays that count against it)', () => {
  const day = fc.integer({ min: 0, max: 1500 }).map((n) => addDays('2026-01-01', n));
  const holiday: fc.Arbitrary<Holiday> = fc.record({
    date: fc.integer({ min: 0, max: 1600 }).map((n) => addDays('2026-01-01', n)),
    kind: fc.constantFrom('fixed' as const, 'substitute' as const, 'gazetted' as const),
    announcedOn: fc.option(fc.integer({ min: 0, max: 1600 }).map((n) => addDays('2026-01-01', n)), { nil: null }),
  });
  const holidays = fc.uniqueArray(holiday, { maxLength: 12, selector: (h) => h.date });
  const kindAndDays = fc.oneof(
    fc.integer({ min: 1, max: 60 }).map((wd) => ({ kind: 'advocate_response' as const, workingDays: wd as number | null })),
    fc.constant({ kind: 'fee_note_6d' as const, workingDays: null as number | null }),
  );
  const workedWith = (kind: RecomputeDeadline['kind'], startsOn: string, workingDays: number | null, dates: string[]) =>
    kind === 'advocate_response' ? answerDeadline(startsOn, workingDays!, dates) : feeNoteDeadline(startsOn, dates);

  it('an answer from Mon 14 Dec 2026, 10 working days, with Christmas and Boxing Day: Tue 29 Dec', () => {
    expect(firstLastDay('advocate_response', '2026-12-14', 10, [])).toBe('2026-12-28');
    expect(firstLastDay('advocate_response', '2026-12-14', 10, [fixed('2026-12-25'), fixed('2026-12-26')])).toBe('2026-12-29');
  });

  it('a gazetted holiday counts only when announced on or before the last day it would move', () => {
    const base = [fixed('2026-12-25')];
    // last day Tue 29 Dec; a holiday on Mon 28 Dec announced on the 29th counts and moves it to Wed 30 Dec
    expect(firstLastDay('advocate_response', '2026-12-14', 10, [...base, { date: '2026-12-28', kind: 'gazetted', announcedOn: '2026-12-29' }])).toBe('2026-12-30');
    // announced on the 31st, after the last day: it does not count
    expect(firstLastDay('advocate_response', '2026-12-14', 10, [...base, { date: '2026-12-28', kind: 'gazetted', announcedOn: '2026-12-31' }])).toBe('2026-12-29');
    // no announcement date: an officer checks it, and nothing moves
    expect(firstLastDay('advocate_response', '2026-12-14', 10, [...base, undated('2026-12-28')])).toBe('2026-12-29');
  });

  it('a fee note ordered on Fri 11 Dec 2026: 14 days is Fri 25 Dec (Christmas), then the weekend, so Mon 28 Dec', () => {
    expect(firstLastDay('fee_note_6d', '2026-12-11', null, [])).toBe('2026-12-25');
    expect(firstLastDay('fee_note_6d', '2026-12-11', null, [fixed('2026-12-25')])).toBe('2026-12-28');
    expect(firstLastDay('fee_note_6d', '2026-12-11', null, [fixed('2026-12-25'), substitute('2026-12-28')])).toBe('2026-12-29');
  });

  it('refuses an answer with no working-day period, and a period below 1', () => {
    expect(() => firstLastDay('advocate_response', '2026-12-14', null, [])).toThrow(RangeError);
    expect(() => firstLastDay('advocate_response', '2026-12-14', 0, [])).toThrow(RangeError);
  });

  it('P: the result is a fixed point: worked out with the holidays that count against it, it gives itself', () => {
    fc.assert(fc.property(day, kindAndDays, holidays, (startsOn, { kind, workingDays }, hs) => {
      const last = firstLastDay(kind, startsOn, workingDays, hs);
      expect(workedWith(kind, startsOn, workingDays, countingDates(hs, last))).toBe(last);
      expect(recomputeDeadline({ id: 'x', kind, status: 'open', startsOn, workingDays, lastDay: last }, hs).lastDay).toBe(last);
    }));
  });

  it('P: with only fixed and substitute holidays it is the rules engine with every holiday', () => {
    const always = fc.uniqueArray(fc.record({
      date: fc.integer({ min: 0, max: 1600 }).map((n) => addDays('2026-01-01', n)),
      kind: fc.constantFrom('fixed' as const, 'substitute' as const),
      announcedOn: fc.constant(null),
    }), { maxLength: 12, selector: (h) => h.date });
    fc.assert(fc.property(day, kindAndDays, always, (startsOn, { kind, workingDays }, hs) => {
      expect(firstLastDay(kind, startsOn, workingDays, hs)).toBe(workedWith(kind, startsOn, workingDays, hs.map((h) => h.date)));
    }));
  });

  it('P: never before the day with no holidays, and never after the day with every holiday counted', () => {
    fc.assert(fc.property(day, kindAndDays, holidays, (startsOn, { kind, workingDays }, hs) => {
      const last = firstLastDay(kind, startsOn, workingDays, hs);
      expect(last >= workedWith(kind, startsOn, workingDays, [])).toBe(true);
      expect(last <= workedWith(kind, startsOn, workingDays, hs.map((h) => h.date))).toBe(true);
      expect(last > startsOn).toBe(true);
    }));
  });

  it('P: one more holiday never makes it earlier, and an undated gazetted holiday never changes it', () => {
    fc.assert(fc.property(day, kindAndDays, holidays, holiday, (startsOn, { kind, workingDays }, hs, extra) => {
      if (hs.some((h) => h.date === extra.date)) return;
      const before = firstLastDay(kind, startsOn, workingDays, hs);
      expect(firstLastDay(kind, startsOn, workingDays, [...hs, extra]) >= before).toBe(true);
      expect(firstLastDay(kind, startsOn, workingDays, [...hs, undated(extra.date)])).toBe(before);
    }));
  });
});
