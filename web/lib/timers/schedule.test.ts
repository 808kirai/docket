import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { answerDeadline, deadlineExpiresAt, feeNoteDeadline } from '../rules';
import { countingDates, firstLastDay, recomputeDeadline, reminderInstant } from './schedule';
import type { Holiday, RecomputeDeadline } from './types';

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

const answer = (lastDay: string, startsOn = '2026-12-01', workingDays = 10): RecomputeDeadline =>
  ({ id: 'd', kind: 'advocate_response', status: 'open', startsOn, workingDays, lastDay });
const fee = (lastDay: string, orderDate = '2026-12-01'): RecomputeDeadline =>
  ({ id: 'f', kind: 'fee_note_6d', status: 'open', startsOn: orderDate, workingDays: null, lastDay });
/** A gazetted holiday announced on 30 Nov 2026: before every deadline in these tests, so it counts. */
const announced = (date: string): Holiday => ({ date, kind: 'gazetted', announcedOn: '2026-11-30' });
const fixed = (date: string): Holiday => ({ date, kind: 'fixed', announcedOn: null });
const substitute = (date: string): Holiday => ({ date, kind: 'substitute', announcedOn: null });
const undated = (date: string): Holiday => ({ date, kind: 'gazetted', announcedOn: null });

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

describe('countingDates (#47: a gazetted holiday counts from its announcement)', () => {
  const gazetted = (announcedOn: string | null): Holiday => ({ date: '2026-12-09', kind: 'gazetted', announcedOn });

  it('counts when it was announced on or before the last day, the last day included', () => {
    expect(countingDates([gazetted('2026-12-15')], '2026-12-15')).toEqual(['2026-12-09']);
    expect(countingDates([gazetted('2026-12-01')], '2026-12-15')).toEqual(['2026-12-09']);
    expect(countingDates([gazetted('2026-12-16')], '2026-12-15')).toEqual([]);
  });

  it('fixed and substitute holidays always count, announced or not', () => {
    expect(countingDates([fixed('2026-12-25'), substitute('2026-12-28')], '2026-01-01')).toEqual(['2026-12-25', '2026-12-28']);
  });

  it('a gazetted holiday with no announcement date does not count yet', () => {
    expect(countingDates([gazetted(null)], '2026-12-31')).toEqual([]);
  });
});

describe('recomputeDeadline (R03: a counting holiday moves an answer later; nothing else does)', () => {
  it('a holiday inside the period moves the last day one working day on', () => {
    expect(recomputeDeadline(answer('2026-12-15'), [announced('2026-12-09')]).lastDay).toBe('2026-12-16');
  });

  it('a weekend holiday, or one after the last day, moves nothing', () => {
    expect(recomputeDeadline(answer('2026-12-15'), [announced('2026-12-12')]).lastDay).toBe('2026-12-15'); // a Saturday
    expect(recomputeDeadline(answer('2026-12-15'), [announced('2026-12-25')]).lastDay).toBe('2026-12-15');
  });

  it('a stored last day later than the count stays: a deadline never moves earlier', () => {
    expect(recomputeDeadline(answer('2026-12-20'), []).lastDay).toBe('2026-12-20');
  });

  it('a holiday announced after the last day does not move it, even if it falls inside the period', () => {
    const late: Holiday = { date: '2026-12-09', kind: 'gazetted', announcedOn: '2026-12-16' };
    expect(recomputeDeadline(answer('2026-12-15'), [late]).lastDay).toBe('2026-12-15');
  });

  it('a holiday announced on the last day counts', () => {
    const on: Holiday = { date: '2026-12-09', kind: 'gazetted', announcedOn: '2026-12-15' };
    expect(recomputeDeadline(answer('2026-12-15'), [on]).lastDay).toBe('2026-12-16');
  });

  it('a fixed or substitute holiday counts even with no announcement date', () => {
    expect(recomputeDeadline(answer('2026-12-15'), [fixed('2026-12-09')]).lastDay).toBe('2026-12-16');
    expect(recomputeDeadline(answer('2026-12-15'), [substitute('2026-12-09')]).lastDay).toBe('2026-12-16');
  });

  it('an undated gazetted holiday moves nothing; an officer is told only if it would have changed the deadline', () => {
    expect(recomputeDeadline(answer('2026-12-15'), [undated('2026-12-09')])).toEqual({ lastDay: '2026-12-15', officerHolidays: ['2026-12-09'] });
    expect(recomputeDeadline(answer('2026-12-15'), [undated('2026-12-12')])).toEqual({ lastDay: '2026-12-15', officerHolidays: [] }); // a Saturday
    expect(recomputeDeadline(answer('2026-12-15'), [undated('2026-12-25')])).toEqual({ lastDay: '2026-12-15', officerHolidays: [] });
  });

  it('an undated holiday is evaluated when its announcement date is filled in', () => {
    expect(recomputeDeadline(answer('2026-12-15'), [undated('2026-12-09')]).lastDay).toBe('2026-12-15');
    expect(recomputeDeadline(answer('2026-12-15'), [announced('2026-12-09')]).lastDay).toBe('2026-12-16');
  });

  it('a second holiday that falls on the new last day moves it again, in announcement order', () => {
    const first: Holiday = { date: '2026-12-09', kind: 'gazetted', announcedOn: '2026-12-02' };
    const second: Holiday = { date: '2026-12-16', kind: 'gazetted', announcedOn: '2026-12-03' };
    // 9 Dec moves 15 Dec to 16 Dec; 16 Dec was announced before the new last day, so it counts too: 17 Dec
    expect(recomputeDeadline(answer('2026-12-15'), [first, second]).lastDay).toBe('2026-12-17');
  });

  it('a holiday announced after the moved last day does not count', () => {
    const first: Holiday = { date: '2026-12-09', kind: 'gazetted', announcedOn: '2026-12-02' };
    const later: Holiday = { date: '2026-12-16', kind: 'gazetted', announcedOn: '2026-12-20' };
    expect(recomputeDeadline(answer('2026-12-15'), [first, later]).lastDay).toBe('2026-12-16');
  });

  it('P: never earlier than the stored day, and a bigger set of holidays is never earlier', () => {
    const day = fc.integer({ min: 0, max: 800 }).map((n) => addDays('2026-01-01', n));
    const holiday = fc.record({
      date: day,
      kind: fc.constantFrom('fixed' as const, 'substitute' as const, 'gazetted' as const),
      announcedOn: fc.option(day, { nil: null }),
    }) as fc.Arbitrary<Holiday>;
    fc.assert(fc.property(day, fc.integer({ min: 1, max: 30 }), fc.uniqueArray(holiday, { maxLength: 10 }),
      fc.uniqueArray(holiday, { maxLength: 10 }), (startsOn, workingDays, first, more) => {
        const stored = answerDeadline(startsOn, workingDays, []);
        const deadline = answer(stored, startsOn, workingDays);
        const withFirst = recomputeDeadline(deadline, first).lastDay;
        const withMore = recomputeDeadline(deadline, [...first, ...more]).lastDay;
        expect(withFirst >= stored).toBe(true);
        expect(withMore >= withFirst).toBe(true);
      }), { numRuns: 300 });
  });

  it('P: working it out again after the move changes nothing', () => {
    const day = fc.integer({ min: 0, max: 800 }).map((n) => addDays('2026-01-01', n));
    const holiday = fc.record({ date: day, kind: fc.constant('gazetted' as const), announcedOn: day }) as fc.Arbitrary<Holiday>;
    fc.assert(fc.property(day, fc.integer({ min: 1, max: 30 }), fc.uniqueArray(holiday, { maxLength: 10 }),
      (startsOn, workingDays, all) => {
        const stored = answerDeadline(startsOn, workingDays, []);
        const once = recomputeDeadline(answer(stored, startsOn, workingDays), all).lastDay;
        expect(recomputeDeadline(answer(once, startsOn, workingDays), all).lastDay).toBe(once);
      }), { numRuns: 300 });
  });
});

describe('recomputeDeadline (R09: only a counting holiday on the last day moves a fee note)', () => {
  // Order Mon 1 Dec: 14 days on is Tue 15 Dec.
  it('a holiday on the last day moves it to the next day that is not excluded', () => {
    expect(recomputeDeadline(fee('2026-12-15'), [announced('2026-12-15')]).lastDay).toBe('2026-12-16');
  });

  it('a holiday inside the period but not on the last day does not move it', () => {
    expect(recomputeDeadline(fee('2026-12-15'), [announced('2026-12-09')]).lastDay).toBe('2026-12-15');
  });

  it('a holiday announced after the expiry does not move it', () => {
    const late: Holiday = { date: '2026-12-15', kind: 'gazetted', announcedOn: '2026-12-16' };
    expect(recomputeDeadline(fee('2026-12-15'), [late]).lastDay).toBe('2026-12-15');
  });

  it('a second holiday on the new last day moves it again', () => {
    expect(feeNoteDeadline('2026-12-01', ['2026-12-15'])).toBe('2026-12-16');
    expect(recomputeDeadline(fee('2026-12-15'), [announced('2026-12-15'), announced('2026-12-16')]).lastDay).toBe('2026-12-17');
  });

  it('an undated gazetted holiday on the last day is an officer check, and nothing moves', () => {
    expect(recomputeDeadline(fee('2026-12-15'), [undated('2026-12-15')])).toEqual({ lastDay: '2026-12-15', officerHolidays: ['2026-12-15'] });
  });
});

describe('recomputeDeadline repeats until nothing moves (a gazetted holiday can be brought in by a moved day)', () => {
  // Served Mon 30 Nov 2026, 10 working days: the stored last day is Mon 14 Dec. Checked against the rules engine.
  const served = '2026-11-30';
  it('a holiday announced on or before the moved last day counts, and a holiday announced after it does not', () => {
    expect(answerDeadline(served, 10, [])).toBe('2026-12-14');
    const h1: Holiday = { date: '2026-12-09', kind: 'gazetted', announcedOn: '2026-11-30' }; // Wed, announced before the stored day
    const h2: Holiday = { date: '2026-12-15', kind: 'gazetted', announcedOn: '2026-12-15' }; // Tue, announced on the moved day
    const h3: Holiday = { date: '2026-12-16', kind: 'gazetted', announcedOn: '2026-12-17' }; // Wed, announced after the moved day
    expect(answerDeadline(served, 10, ['2026-12-09'])).toBe('2026-12-15'); // one pass: H1 alone moves it to Tue
    expect(answerDeadline(served, 10, ['2026-12-09', '2026-12-15'])).toBe('2026-12-16'); // H2 counts on the moved day
    expect(recomputeDeadline(answer('2026-12-14', served, 10), [h1]).lastDay).toBe('2026-12-15');
    expect(recomputeDeadline(answer('2026-12-14', served, 10), [h1, h2]).lastDay).toBe('2026-12-16');
    expect(recomputeDeadline(answer('2026-12-14', served, 10), [h1, h2, h3]).lastDay).toBe('2026-12-16'); // H3 is not counted
  });
});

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
