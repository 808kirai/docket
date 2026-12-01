import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { answerDeadline, deadlineExpiresAt, feeNoteDeadline } from '../rules';
import { answerDeadlineRow, feeNoteDeadlineRow } from './rows';

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

describe('answerDeadlineRow (R03)', () => {
  it('is the last day from answerDeadline() and its expiry from deadlineExpiresAt()', () => {
    expect(answerDeadlineRow({ caseId: 'c', servedOn: '2026-11-30', workingDays: 10, holidays: ['2026-12-25'] })).toEqual({
      case_id: 'c', kind: 'advocate_response', starts_on: '2026-11-30', working_days: 10, last_day: '2026-12-14',
      due_at: '2026-12-14T21:00:00.000Z', rule_ref: 'R03',
    });
  });

  it('P: the expiry is 00:00 Nairobi after the last day, for any notice', () => {
    const day = fc.integer({ min: 0, max: 2000 }).map((n) => addDays('2026-01-01', n));
    fc.assert(fc.property(day, fc.integer({ min: 1, max: 60 }), fc.uniqueArray(day, { maxLength: 8 }), (servedOn, workingDays, holidays) => {
      const row = answerDeadlineRow({ caseId: 'c', servedOn, workingDays, holidays });
      expect(row.last_day).toBe(answerDeadline(servedOn, workingDays, holidays));
      expect(row.due_at).toBe(deadlineExpiresAt(row.last_day));
      expect(Date.parse(row.due_at) - Date.parse(`${row.last_day}T00:00:00Z`)).toBe(DAY - 3 * 3_600_000);
    }), { numRuns: 200 });
  });
});

describe('feeNoteDeadlineRow (R09)', () => {
  it('counts 14 days from the date of the order, and rolls past an excluded day', () => {
    // Tue 1 Dec + 14 days = Tue 15 Dec
    expect(feeNoteDeadlineRow({ caseId: 'c', orderDate: '2026-12-01', holidays: [] })).toEqual({
      case_id: 'c', kind: 'fee_note_6d', starts_on: '2026-12-01', last_day: '2026-12-15',
      due_at: '2026-12-15T21:00:00.000Z', rule_ref: 'R09',
    });
    // a holiday on the 15th moves it to the 16th
    expect(feeNoteDeadlineRow({ caseId: 'c', orderDate: '2026-12-01', holidays: ['2026-12-15'] }).last_day).toBe('2026-12-16');
  });

  it('has no service date: served_at never moves the deadline (Q8)', () => {
    expect(Object.keys(feeNoteDeadlineRow({ caseId: 'c', orderDate: '2026-12-01', holidays: [] }))).not.toContain('served_at');
  });

  it('P: the last day is feeNoteDeadline(), the expiry follows it, and it is never before the order date + 14', () => {
    const day = fc.integer({ min: 0, max: 2000 }).map((n) => addDays('2026-01-01', n));
    fc.assert(fc.property(day, fc.uniqueArray(day, { maxLength: 8 }), (orderDate, holidays) => {
      const row = feeNoteDeadlineRow({ caseId: 'c', orderDate, holidays });
      expect(row.last_day).toBe(feeNoteDeadline(orderDate, holidays));
      expect(row.due_at).toBe(deadlineExpiresAt(row.last_day));
      expect(row.last_day >= addDays(orderDate, 14)).toBe(true);
    }), { numRuns: 200 });
  });
});
