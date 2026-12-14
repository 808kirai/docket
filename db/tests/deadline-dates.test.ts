// 0025: the SQL ports of the deadline rules agree with the TS rules engine (R03, R09), and the constant copies agree
// with web/lib/rules/constants.ts. Random inputs, about 200 of each.
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerDeadline, feeNoteDeadline } from '../../web/lib/rules/index';
import { FEE_NOTE_DAYS, SATURDAY_IS_EXCLUDED } from '../../web/lib/rules/constants';
import { countingDates, firstLastDay } from '../../web/lib/timers/schedule';
import type { Holiday } from '../../web/lib/timers/types';
import { errorOf, startDb, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await startDb(); });
afterAll(() => db.close());

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const date = (from: number, to: number) => fc.integer({ min: from, max: to }).map((n) => addDays('2026-01-01', n));
const holiday: fc.Arbitrary<Holiday> = fc.record({
  date: date(0, 900),
  kind: fc.constantFrom('fixed' as const, 'substitute' as const, 'gazetted' as const),
  announcedOn: fc.option(date(0, 900), { nil: null }),
});
const holidaySet = fc.uniqueArray(holiday, { minLength: 0, maxLength: 25, selector: (h) => h.date });
const RUNS = { numRuns: 200 };

/** Replaces every holiday with `hs`, inside the current (undone) transaction. */
async function useHolidays(hs: readonly Holiday[]): Promise<void> {
  await db.query('delete from public.public_holidays');
  for (const h of hs) {
    await db.query(`insert into public.public_holidays (date, name, kind, announced_on) values ($1, 'Test holiday', $2, $3)`,
      [h.date, h.kind, h.announcedOn]);
  }
}
const one = async <T>(sql: string, params: unknown[]): Promise<T> => (await db.query<{ v: T }>(sql, params))[0]!.v;

describe('constant copies (a database copy of a legal constant, checked against constants.ts)', () => {
  it('app.fee_note_days() is FEE_NOTE_DAYS and app.saturday_is_excluded() is SATURDAY_IS_EXCLUDED', async () => {
    expect(Number(await one('select app.fee_note_days() as v', []))).toBe(FEE_NOTE_DAYS);
    expect(await one('select app.saturday_is_excluded() as v', [])).toBe(SATURDAY_IS_EXCLUDED);
  });

  it('none of the 0025 functions is callable by an API role', async () => {
    const rows = await db.query<{ fn: string; role: string }>(`
      select p.proname as fn, r.rolname as role from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      cross join (select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) r
      where n.nspname = 'app' and p.proname in ('fee_note_days', 'saturday_is_excluded', 'counting_holidays',
        'answer_last_day_with', 'fee_note_last_day_with', 'initial_last_day')
        and has_function_privilege(r.rolname, p.oid, 'execute')`);
    expect(rows).toEqual([]);
  });
});

describe('the pure day sums: SQL and TS agree', () => {
  it('app.answer_last_day_with is answerDeadline', async () => {
    await fc.assert(fc.asyncProperty(date(0, 900), fc.integer({ min: 1, max: 60 }), fc.uniqueArray(date(0, 1000), { maxLength: 20 }),
      async (start, wd, hs) => {
        const sql = await one<string>('select app.answer_last_day_with($1::date, $2, $3::date[])::text as v', [start, wd, hs]);
        expect(sql).toBe(answerDeadline(start, wd, hs));
      }), RUNS);
  });

  it('app.fee_note_last_day_with is feeNoteDeadline', async () => {
    await fc.assert(fc.asyncProperty(date(0, 900), fc.uniqueArray(date(0, 1000), { maxLength: 20 }), async (start, hs) => {
      const sql = await one<string>('select app.fee_note_last_day_with($1::date, $2::date[])::text as v', [start, hs]);
      expect(sql).toBe(feeNoteDeadline(start, hs));
    }), RUNS);
  });

  it('a period below 1 or none at all is refused', async () => {
    expect(await errorOf(db.query(`select app.answer_last_day_with('2026-12-14', 0, '{}')`))).toBe('22023 working_days_invalid');
    expect(await errorOf(db.query(`select app.answer_last_day_with('2026-12-14', null, '{}')`))).toBe('22023 working_days_invalid');
    expect(await errorOf(db.query(`select app.initial_last_day('advocate_response', '2026-12-14', null)`))).toBe('22023 working_days_invalid');
    expect(await errorOf(db.query(`select app.initial_last_day('instalment', '2026-12-14', 10)`))).toBe('22023 deadline_kind_not_counted');
  });
});

describe('the holidays: SQL and TS agree', () => {
  it('app.counting_holidays is countingDates', async () => {
    await fc.assert(fc.asyncProperty(holidaySet, fc.array(date(0, 900), { minLength: 1, maxLength: 5 }), async (hs, lastDays) => {
      await db.undo(async () => {
        await useHolidays(hs);
        for (const last of lastDays) {
          const sql = await one<string[]>('select app.counting_holidays($1::date)::text[] as v', [last]);
          expect(sql).toEqual(countingDates(hs, last).sort());
        }
      });
    }), { numRuns: 40 });
  });

  it('app.initial_last_day is firstLastDay, for answers and fee notes', async () => {
    let checked = 0;
    await fc.assert(fc.asyncProperty(holidaySet,
      fc.array(fc.tuple(date(0, 850), fc.option(fc.integer({ min: 1, max: 60 }), { nil: null })), { minLength: 5, maxLength: 5 }),
      async (hs, inputs) => {
        await db.undo(async () => {
          await useHolidays(hs);
          for (const [start, wd] of inputs) {
            const kind = wd === null ? 'fee_note_6d' : 'advocate_response';
            const sql = await one<string>('select app.initial_last_day($1::public.deadline_kind, $2::date, $3)::text as v', [kind, start, wd]);
            expect(sql).toBe(firstLastDay(kind, start, wd, hs));
            checked += 1;
          }
        });
      }), { numRuns: 40 });
    expect(checked).toBeGreaterThanOrEqual(200);
  });

  it('a holiday brought in by a moved day: a gazetted one announced on the new last day counts', async () => {
    await db.undo(async () => {
      const hs: Holiday[] = [
        { date: '2026-12-25', kind: 'fixed', announcedOn: null },
        { date: '2026-12-28', kind: 'gazetted', announcedOn: '2026-12-29' },
      ];
      await useHolidays(hs);
      expect(await one('select app.initial_last_day(\'advocate_response\', \'2026-12-14\', 10)::text as v', [])).toBe('2026-12-30');
      expect(firstLastDay('advocate_response', '2026-12-14', 10, hs)).toBe('2026-12-30');
    });
  });
});
