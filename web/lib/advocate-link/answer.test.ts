import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyAnswer } from '../ledger/lines';
import { buildAnswer } from './answer';
import { LinkError } from './errors';

const L1 = '11111111-1111-4111-8111-111111111111';
const L2 = '22222222-2222-4222-8222-222222222222';
const DOC = '33333333-3333-4333-8333-333333333333';
const AMOUNTS = new Map([[L1, 100_000], [L2, 250_000]]);

const refusedWith = (input: unknown, amounts = AMOUNTS) => {
  try {
    buildAnswer(input, amounts);
    return 'accepted';
  } catch (error) {
    return error instanceof LinkError ? error.code : `not a LinkError: ${String(error)}`;
  }
};

describe('an answer that is checked before it is sent', () => {
  it('builds the database lines for an answer that settles every line', () => {
    const built = buildAnswer({
      statement: '  we hold part for fees  ',
      lines: [
        { ledgerLineId: L1, position: 'admit' },
        { ledgerLineId: L2, position: 'admit_part', admittedCents: 100_000, reason: 'fees_claimed', reasonText: 'fees', evidenceDocId: DOC },
      ],
      documentIds: [DOC, DOC],
    }, AMOUNTS);
    expect(built).toEqual({
      statement: 'we hold part for fees',
      lines: [
        { ledger_line_id: L1, position: 'admit' },
        { ledger_line_id: L2, position: 'admit_part', admitted_cents: 100_000, reason_code: 'fees_claimed', reason: 'fees', evidence_doc_id: DOC },
      ],
      documentIds: [DOC],
    });
  });

  it('refuses a line that is not open, given twice, or left out', () => {
    const other = '44444444-4444-4444-8444-444444444444';
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'admit' }, { ledgerLineId: L2, position: 'dispute' }, { ledgerLineId: other, position: 'dispute' }] })).toBe('lines_mismatch');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'admit' }, { ledgerLineId: L1, position: 'dispute' }] })).toBe('lines_mismatch');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'admit' }] })).toBe('lines_mismatch');
  });

  it('refuses an answer that does not fit its line, with the ledger rules', () => {
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'admit', admittedCents: 5 }, { ledgerLineId: L2, position: 'dispute' }] })).toBe('bad_answer');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'admit', reason: 'other' }, { ledgerLineId: L2, position: 'dispute' }] })).toBe('bad_answer');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'admit_part', admittedCents: 100_000, reason: 'other' }, { ledgerLineId: L2, position: 'dispute' }] })).toBe('bad_answer');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'dispute', admittedCents: 3 }, { ledgerLineId: L2, position: 'dispute' }] })).toBe('bad_answer');
  });

  it('refuses a shape it does not know, with bad_input and no detail', () => {
    const base = { lines: [{ ledgerLineId: L1, position: 'admit' }, { ledgerLineId: L2, position: 'dispute' }] };
    expect(refusedWith({ ...base, extra: 'x' })).toBe('bad_input');
    expect(refusedWith({ lines: [{ ledgerLineId: 'nope', position: 'admit' }] })).toBe('bad_input');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'maybe' }] })).toBe('bad_input');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'admit', reason: 'bogus' }] })).toBe('bad_input');
    expect(refusedWith({ ...base, statement: 'x'.repeat(20_001) })).toBe('bad_input');
    expect(refusedWith({ lines: [{ ledgerLineId: L1, position: 'dispute', reasonText: 'x'.repeat(5_001) }] })).toBe('bad_input');
    expect(refusedWith({ lines: [] })).toBe('bad_input');
    expect(refusedWith(null)).toBe('bad_input');
  });

  it('never refuses with a message that echoes the input', () => {
    const secretish = 'PII-ADVOCATE-NAME';
    try {
      buildAnswer({ statement: 1, lines: [{ ledgerLineId: secretish, position: 'admit' }] }, AMOUNTS);
    } catch (error) {
      expect((error as Error).message).not.toContain(secretish);
    }
  });

  it('property: the cents it sends are the ones the ledger rules give, for any answer', () => {
    const answer = fc.oneof(
      fc.constant({ position: 'admit' as const }),
      fc.integer({ min: 1, max: 99_999 }).map((cents) => ({ position: 'admit_part' as const, admittedCents: cents, reason: 'fees_claimed' as const })),
      fc.constantFrom('fees_claimed', 'never_received', 'other').map((reason) => ({ position: 'dispute' as const, reason: reason as 'never_received' })),
    );
    fc.assert(fc.property(answer, answer, (first, second) => {
      const built = buildAnswer({
        lines: [{ ledgerLineId: L1, ...first }, { ledgerLineId: L2, ...second }],
      }, AMOUNTS);
      const expectedFirst = applyAnswer({ amount_cents: 100_000 }, first);
      const expectedSecond = applyAnswer({ amount_cents: 250_000 }, second);
      const [a, b] = built.lines;
      expect(a!.position).toBe(first.position);
      expect(b!.position).toBe(second.position);
      if (first.position === 'admit_part') expect(a!.admitted_cents).toBe(expectedFirst.admitted_cents);
      if (second.position === 'admit_part') expect(b!.admitted_cents).toBe(expectedSecond.admitted_cents);
      if (second.position === 'dispute') expect(b!.admitted_cents).toBeUndefined();
    }), { numRuns: 300 });
  });
});
