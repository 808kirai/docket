import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { ledgerTotals } from '../rules';
import { applyAnswer, markUnanswered, newClaimLine, NOT_ADMITTED_REASONS } from './lines';
import { toRuleLine } from './rows';
import type { LineRow, LineUpdate } from './types';

const CASE = '11111111-2222-4333-8444-555555555555';
const DOC = '7f3a9c52-1b4e-4d8a-9e60-2c5f8a1d3b70';

// A copy of the database check ledger_lines_admitted_fits_status (db/migrations/0002_tables.sql),
// written out here so a property test can hold applyAnswer to it. db/tests/parity.test.ts holds
// the real table to ledgerTotals, and db/tests/ledger-access.test.ts holds these rows to the table.
function fitsStatus(u: LineUpdate, amount: number): boolean {
  switch (u.status) {
    case 'admitted': return (u.admitted_cents ?? amount) === amount;
    case 'partly_admitted': return u.admitted_cents !== null && u.admitted_cents > 0 && u.admitted_cents < amount;
    default: return (u.admitted_cents ?? 0) === 0;
  }
}

const asRow = (amount: number, u: LineUpdate): LineRow => ({
  id: 'l', case_id: CASE, transaction_id: null, description: 'd', amount_cents: amount,
  status: u.status, admitted_cents: u.admitted_cents, not_admitted_reason: u.not_admitted_reason,
  source_ref: 'manual:complainant',
});

describe('newClaimLine', () => {
  const input = { caseId: CASE, description: 'Deposit for the plot', amountCents: 4_500_000, sourceRef: 'manual:complainant' };

  it('builds the row to insert; the status is left to the column default (claimed)', () => {
    const row = newClaimLine(input);
    expect(row).toEqual({
      case_id: CASE, transaction_id: null, description: 'Deposit for the plot', amount_cents: 4_500_000,
      source_ref: 'manual:complainant',
    });
    expect('status' in row).toBe(false);
  });

  it('accepts a statement row as the source and a zero amount', () => {
    expect(newClaimLine({ ...input, sourceRef: `doc:${DOC}#row:3`, amountCents: 0 }).source_ref).toBe(`doc:${DOC}#row:3`);
  });

  it.each([-1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1])('refuses the amount %s', (amountCents) => {
    expect(() => newClaimLine({ ...input, amountCents })).toThrow(RangeError);
  });

  it('refuses an empty description, a name as the source, and a bad id', () => {
    expect(() => newClaimLine({ ...input, description: '   ' })).toThrow(RangeError);
    expect(() => newClaimLine({ ...input, sourceRef: 'manual:Wanjiku Kamau' })).toThrow(RangeError);
    expect(() => newClaimLine({ ...input, caseId: 'x' })).toThrow(RangeError);
    expect(() => newClaimLine({ ...input, transactionId: 'x' })).toThrow(RangeError);
  });
});

describe('applyAnswer', () => {
  const line = { amount_cents: 4_500_000 };

  it('admit: admitted in full', () => {
    expect(applyAnswer(line, { position: 'admit' })).toEqual({
      status: 'admitted', admitted_cents: 4_500_000, not_admitted_reason: null,
    });
  });

  it('admit_part: partly admitted, with the reason for the rest', () => {
    expect(applyAnswer(line, { position: 'admit_part', admittedCents: 1_000_000, reason: 'fees_claimed' })).toEqual({
      status: 'partly_admitted', admitted_cents: 1_000_000, not_admitted_reason: 'fees_claimed',
    });
  });

  it('dispute: disputed, admits nothing', () => {
    expect(applyAnswer(line, { position: 'dispute', reason: 'never_received' })).toEqual({
      status: 'disputed', admitted_cents: 0, not_admitted_reason: 'never_received',
    });
    expect(applyAnswer(line, { position: 'dispute' }).not_admitted_reason).toBeNull();
  });

  it('accepts the whole amount with admit and 0 with dispute, the way a form may send them', () => {
    expect(applyAnswer(line, { position: 'admit', admittedCents: 4_500_000 }).status).toBe('admitted');
    expect(applyAnswer(line, { position: 'dispute', admittedCents: 0 }).status).toBe('disputed');
  });

  it.each([
    ['admit_part with no amount', { position: 'admit_part' as const }],
    ['admit_part of 0', { position: 'admit_part' as const, admittedCents: 0 }],
    ['admit_part of the whole amount (that is admit)', { position: 'admit_part' as const, admittedCents: 4_500_000 }],
    ['admit_part of more than the amount', { position: 'admit_part' as const, admittedCents: 4_500_001 }],
    ['admit_part of a fraction of a cent', { position: 'admit_part' as const, admittedCents: 10.5 }],
    ['admit_part of a negative amount', { position: 'admit_part' as const, admittedCents: -1 }],
    ['admit of a different amount', { position: 'admit' as const, admittedCents: 100 }],
    ['admit with a reason', { position: 'admit' as const, reason: 'other' as const }],
    ['dispute with an admitted amount', { position: 'dispute' as const, admittedCents: 100 }],
    ['an unknown reason', { position: 'dispute' as const, reason: 'because' as never }],
    ['an unknown position', { position: 'maybe' as never }],
  ])('refuses %s', (_label, answer) => {
    expect(() => applyAnswer(line, answer)).toThrow(RangeError);
  });

  it('a line of 0 can be admitted or disputed, and part of it cannot be admitted', () => {
    expect(applyAnswer({ amount_cents: 0 }, { position: 'admit' }).admitted_cents).toBe(0);
    expect(applyAnswer({ amount_cents: 0 }, { position: 'dispute' }).status).toBe('disputed');
    expect(() => applyAnswer({ amount_cents: 0 }, { position: 'admit_part', admittedCents: 1 })).toThrow(RangeError);
  });

  it('takes a bigint column given as a string', () => {
    expect(applyAnswer({ amount_cents: '4500000' }, { position: 'admit' }).admitted_cents).toBe(4_500_000);
  });

  it('M5: a disputed line, answered again as admitted, moves into the admitted total', () => {
    const disputed = asRow(4_500_000, applyAnswer(line, { position: 'dispute' }));
    expect(ledgerTotals([toRuleLine(disputed)]).admittedCents).toBe(0);
    expect(ledgerTotals([toRuleLine(disputed)]).disputedCents).toBe(4_500_000);
    const admitted = asRow(4_500_000, applyAnswer(disputed, { position: 'admit' }));
    expect(ledgerTotals([toRuleLine(admitted)]).admittedCents).toBe(4_500_000);
    expect(ledgerTotals([toRuleLine(admitted)]).disputedCents).toBe(0);
  });
});

describe('markUnanswered', () => {
  it('builds the update for a claimed or already unanswered line', () => {
    const expected = { status: 'unanswered', admitted_cents: null, not_admitted_reason: null };
    expect(markUnanswered({ status: 'claimed' })).toEqual(expected);
    expect(markUnanswered({ status: 'unanswered' })).toEqual(expected);
  });

  it.each(['admitted', 'partly_admitted', 'disputed'] as const)('refuses a %s line, so an answer is never wiped', (status) => {
    expect(() => markUnanswered({ status })).toThrow(RangeError);
  });

  it('what it builds fits the database check and the rules module', () => {
    const u = markUnanswered({ status: 'claimed' });
    expect(fitsStatus(u, 5000)).toBe(true);
    expect(ledgerTotals([toRuleLine(asRow(5000, u))]).unansweredCents).toBe(5000);
  });
});

describe('applyAnswer: properties', () => {
  const amount = fc.integer({ min: 0, max: 10_000_000_000 });
  const reason = fc.option(fc.constantFrom(...NOT_ADMITTED_REASONS), { nil: undefined });

  // Any answer that applyAnswer accepts, over any amount.
  const answer = amount.chain((a) =>
    fc.oneof(
      reason.map((r) => ({ a, answer: { position: 'dispute' as const, reason: r } })),
      fc.constant({ a, answer: { position: 'admit' as const } }),
      a >= 2
        ? fc.tuple(fc.integer({ min: 1, max: a - 1 }), reason).map(([part, r]) => ({
            a, answer: { position: 'admit_part' as const, admittedCents: part, reason: r },
          }))
        : fc.constant({ a, answer: { position: 'admit' as const } }),
    ),
  );

  it('the columns always satisfy the database check, and ledgerTotals never throws on them', () => {
    fc.assert(
      fc.property(answer, ({ a, answer: ans }) => {
        const update = applyAnswer({ amount_cents: a }, ans);
        expect(fitsStatus(update, a)).toBe(true);
        const t = ledgerTotals([toRuleLine(asRow(a, update))]);
        expect(t.totalCents).toBe(a);
      }),
      { numRuns: 1000 },
    );
  });

  it('the line splits into admitted and not admitted with nothing lost: no bucket is negative', () => {
    fc.assert(
      fc.property(answer, ({ a, answer: ans }) => {
        const t = ledgerTotals([toRuleLine(asRow(a, applyAnswer({ amount_cents: a }, ans)))]);
        for (const v of Object.values(t)) expect(v).toBeGreaterThanOrEqual(0);
        expect(t.admittedCents + t.claimedCents + t.disputedCents + t.unansweredCents).toBe(t.totalCents);
      }),
      { numRuns: 500 },
    );
  });

  it('anything out of range is refused, never repaired: no output for admit_part outside 0 < x < amount', () => {
    fc.assert(
      fc.property(amount, fc.integer({ min: -1000, max: 20_000_000_000 }), (a, part) => {
        fc.pre(!(part > 0 && part < a));
        expect(() => applyAnswer({ amount_cents: a }, { position: 'admit_part', admittedCents: part })).toThrow(RangeError);
      }),
      { numRuns: 500 },
    );
  });
});
