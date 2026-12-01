import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { netHeldCents } from '../rules';
import {
  FLOW_DIRECTIONS, isIsoDate, movementFromLedgerRow, newManualMovement, toCents, toRuleLine, toRuleMovement,
} from './rows';
import { parseSourceRef } from './source';
import type { LineRow, MovementRow } from './types';

const CASE = '11111111-2222-4333-8444-555555555555';
const OFFICER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const DOC = '7f3a9c52-1b4e-4d8a-9e60-2c5f8a1d3b70';
const CTX = { caseId: CASE, documentId: DOC, enteredBy: OFFICER };

describe('toCents', () => {
  it('accepts a number and a string of digits (what a driver gives for bigint)', () => {
    expect(toCents(0)).toBe(0);
    expect(toCents(4_500_000)).toBe(4_500_000);
    expect(toCents('4500000')).toBe(4_500_000);
    expect(toCents(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '-1', '1.5', '1e3', ' 5', '', 'abc',
    String(Number.MAX_SAFE_INTEGER + 2), null, undefined, {}, [], true])('refuses %j', (value) => {
    expect(() => toCents(value as never)).toThrow(RangeError);
  });
});

describe('toRuleLine and toRuleMovement', () => {
  const line: LineRow = {
    id: 'l1', case_id: CASE, transaction_id: null, description: 'Deposit', amount_cents: '4500000',
    status: 'partly_admitted', admitted_cents: '1000000', not_admitted_reason: 'fees_claimed',
    source_ref: 'manual:complainant',
  };

  it('copies a line into the rules shape, bigints as numbers', () => {
    expect(toRuleLine(line)).toEqual({
      id: 'l1', amountCents: 4_500_000, status: 'partly_admitted', admittedCents: 1_000_000,
      notAdmittedReason: 'fees_claimed',
    });
  });

  it('a null admitted_cents and a null reason are left out, not turned into 0', () => {
    const out = toRuleLine({ ...line, status: 'claimed', admitted_cents: null, not_admitted_reason: null });
    expect(out).toEqual({ id: 'l1', amountCents: 4_500_000, status: 'claimed' });
    expect('admittedCents' in out).toBe(false);
  });

  it('refuses an invalid amount in a row', () => {
    expect(() => toRuleLine({ ...line, amount_cents: -5 })).toThrow(RangeError);
    expect(() => toRuleLine({ ...line, admitted_cents: 2.5 })).toThrow(RangeError);
  });

  it('copies a movement', () => {
    const m: MovementRow = {
      id: 'm1', case_id: CASE, transaction_id: null, direction: 'advocate_to_client',
      amount_cents: '250000', occurred_on: '2025-03-04', source_ref: 'manual:officer', entered_by: OFFICER,
    };
    expect(toRuleMovement(m)).toEqual({
      id: 'm1', amountCents: 250_000, direction: 'advocate_to_client', occurredOn: '2025-03-04',
      sourceRef: 'manual:officer',
    });
  });
});

describe('isIsoDate', () => {
  it.each(['2025-03-04', '2024-02-29', '2000-01-01'])('accepts %s', (d) => expect(isIsoDate(d)).toBe(true));
  it.each(['2025-02-29', '2025-13-01', '2025-00-10', '2025-3-4', '04/03/2025', '', '2025-03-04T00:00:00Z', '2025-03-04 '])(
    'refuses %j', (d) => expect(isIsoDate(d)).toBe(false),
  );
});

describe('movementFromLedgerRow', () => {
  const row = { occurred_on: '2025-03-04', amount_cents: 4_500_000, direction: 'client_to_advocate' as const, row_no: 7 };

  it('builds the row to insert, with the statement row as its source', () => {
    expect(movementFromLedgerRow(row, CTX)).toEqual({
      case_id: CASE, transaction_id: null, direction: 'client_to_advocate', amount_cents: 4_500_000,
      occurred_on: '2025-03-04', source_ref: `doc:${DOC}#row:7`, entered_by: OFFICER,
    });
  });

  it('links an extracted transaction when the caller has one', () => {
    expect(movementFromLedgerRow(row, { ...CTX, transactionId: CASE }).transaction_id).toBe(CASE);
  });

  it.each([
    ['zero amount', { amount_cents: 0 }],
    ['negative amount', { amount_cents: -100 }],
    ['fractional amount', { amount_cents: 10.5 }],
    ['unsafe amount', { amount_cents: Number.MAX_SAFE_INTEGER + 1 }],
    ['unknown direction', { direction: 'sideways' as never }],
    ['bad date', { occurred_on: '2025-02-30' }],
    ['row 0', { row_no: 0 }],
    ['fractional row', { row_no: 1.5 }],
  ])('refuses a statement row with %s', (_label, change) => {
    expect(() => movementFromLedgerRow({ ...row, ...change }, CTX)).toThrow(RangeError);
  });

  it('refuses a bad document id, case id, officer id or transaction id', () => {
    expect(() => movementFromLedgerRow(row, { ...CTX, documentId: 'not-a-uuid' })).toThrow(RangeError);
    expect(() => movementFromLedgerRow(row, { ...CTX, caseId: 'x' })).toThrow(RangeError);
    expect(() => movementFromLedgerRow(row, { ...CTX, enteredBy: '' })).toThrow(RangeError);
    expect(() => movementFromLedgerRow(row, { ...CTX, transactionId: 'x' })).toThrow(RangeError);
  });
});

describe('newManualMovement', () => {
  const input = {
    caseId: CASE, enteredBy: OFFICER, by: 'officer' as const, direction: 'advocate_to_client' as const,
    amountCents: 250_000, occurredOn: '2025-03-04',
  };

  it('builds a manual movement with a fixed-word source', () => {
    expect(newManualMovement(input)).toEqual({
      case_id: CASE, transaction_id: null, direction: 'advocate_to_client', amount_cents: 250_000,
      occurred_on: '2025-03-04', source_ref: 'manual:officer', entered_by: OFFICER,
    });
  });

  it('refuses a name where the fixed word goes', () => {
    expect(() => newManualMovement({ ...input, by: 'Wanjiku Kamau' as 'officer' })).toThrow(RangeError);
  });

  it('refuses a zero amount', () => {
    expect(() => newManualMovement({ ...input, amountCents: 0 })).toThrow(RangeError);
  });
});

describe('movements: properties', () => {
  const direction = fc.constantFrom(...FLOW_DIRECTIONS);
  const date = fc.date({ min: new Date('2015-01-01'), max: new Date('2035-12-31'), noInvalidDate: true })
    .map((d) => d.toISOString().slice(0, 10));
  const statementRow = fc.record({
    occurred_on: date,
    amount_cents: fc.integer({ min: 1, max: 10_000_000_000 }),
    direction,
    row_no: fc.integer({ min: 1, max: 5000 }),
  });

  it('a built movement carries the statement row exactly, and its source reads back to the row', () => {
    fc.assert(
      fc.property(statementRow, (row) => {
        const m = movementFromLedgerRow(row, CTX);
        expect(m.amount_cents).toBe(row.amount_cents);
        expect(m.direction).toBe(row.direction);
        expect(m.occurred_on).toBe(row.occurred_on);
        expect(Number.isInteger(m.amount_cents)).toBe(true);
        expect(parseSourceRef(m.source_ref)).toEqual({ kind: 'doc', documentId: DOC, rowNo: row.row_no });
      }),
      { numRuns: 300 },
    );
  });

  it('the money held from built movements is the signed sum, worked out here by hand', () => {
    fc.assert(
      fc.property(fc.array(statementRow, { maxLength: 40 }), (rows) => {
        const moves = rows.map((r, i) => {
          const built = movementFromLedgerRow(r, CTX);
          return toRuleMovement({ ...built, id: `m${i}` });
        });
        const into = (d: string) => d === 'client_to_advocate' || d === 'third_party_to_advocate';
        const expected = rows.reduce((sum, r) => sum + (into(r.direction) ? r.amount_cents : -r.amount_cents), 0);
        expect(netHeldCents(moves)).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });
});
