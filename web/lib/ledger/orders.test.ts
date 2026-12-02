import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { COMPENSATION_CAP_CENTS } from '../rules/constants';
import { compensationOrder, surrenderOrder } from './orders';
import { DOC_ID, OTHER_CASE_ID, admittedByHand, anyLines, answered, claim, move } from './testing';

const SURRENDER = 'surrender_of_funds_or_property' as const;
const ref = (row: number) => `doc:${DOC_ID}#row:${row}`;

describe('surrenderOrder: Brian and Mama Wanjiku (docs/plan.md), worked out by hand', () => {
  it('Mama Wanjiku: KES 600,000 of KES 850,000 admitted, so the order is for 60,000,000 cents', () => {
    const lines = [answered('l1', 85_000_000, { position: 'admit_part', admittedCents: 60_000_000, reason: 'fees_claimed' }, { source_ref: ref(4) })];
    expect(surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines })).toEqual({
      allowed: true,
      amountCents: 60_000_000,
      reasons: [],
      lines: [{ id: 'l1', description: 'Line l1', admittedCents: 60_000_000, sourceRef: ref(4) }],
    });
  });

  it('Brian: KES 45,000 admitted in full is 4,500,000 cents', () => {
    const lines = [answered('l1', 4_500_000, { position: 'admit' })];
    const order = surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines });
    expect(order.allowed).toBe(true);
    expect(order.amountCents).toBe(4_500_000);
  });

  it('only the admitted part counts: disputed, claimed and unanswered lines add nothing', () => {
    const lines = [
      answered('a', 1000, { position: 'admit' }),
      answered('b', 2000, { position: 'dispute' }),
      claim('c', 4000),
      claim('d', 8000, { status: 'unanswered' }),
      answered('e', 16_000, { position: 'admit_part', admittedCents: 500 }),
    ];
    const order = surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines });
    expect(order.amountCents).toBe(1500);
    expect(order.lines.map((l) => [l.id, l.admittedCents])).toEqual([['a', 1000], ['e', 500]]);
  });
});

describe('surrenderOrder: when 6B may not be drafted (rule codes come from lib/rules)', () => {
  const lines = [answered('l1', 1000, { position: 'admit' })];

  it('R07: a civil suit filed blocks it, and the amount is still reported', () => {
    expect(surrenderOrder({ matter: SURRENDER, civilSuitFiled: true, lines })).toMatchObject({
      allowed: false, amountCents: 1000, reasons: ['R07_CIVIL_SUIT_BAR'],
    });
  });

  it('R07: a matter that is not a surrender matter', () => {
    expect(surrenderOrder({ matter: 'other', civilSuitFiled: false, lines })).toMatchObject({
      allowed: false, reasons: ['R07_NOT_SURRENDER_MATTER'],
    });
  });

  it('R07: nothing admitted', () => {
    expect(surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines: [answered('l1', 1000, { position: 'dispute' })] })).toMatchObject({
      allowed: false, amountCents: 0, reasons: ['R07_NOTHING_UNDISPUTED'], lines: [],
    });
    expect(surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines: [] })).toMatchObject({
      allowed: false, reasons: ['R07_NOTHING_UNDISPUTED'],
    });
  });
});

describe('surrenderOrder takes claim lines only, never the money trail', () => {
  it('a movement row passed in place of a claim line is refused', () => {
    const movements = [move('m1', 'client_to_advocate', 4_500_000)];
    expect(() =>
      surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines: movements as never }),
    ).toThrow(RangeError);
  });

  it('there is no way to give it movements: the type has no such field', () => {
    surrenderOrder({
      matter: SURRENDER,
      civilSuitFiled: false,
      lines: [],
      // @ts-expect-error movements are not an input: only claim lines feed s.53(6B)
      movements: [move('m1', 'client_to_advocate', 1)],
    });
  });

  it('lines from more than one case are refused', () => {
    expect(() =>
      surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines: [claim('a', 1), claim('b', 1, { case_id: OTHER_CASE_ID })] }),
    ).toThrow(RangeError);
  });

  it('an answer that does not fit its status is refused, not summed', () => {
    expect(() =>
      surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines: [claim('a', 100, { status: 'admitted', admitted_cents: 7 })] }),
    ).toThrow(RangeError);
  });
});

describe('surrenderOrder: properties', () => {
  const matter = fc.constantFrom(SURRENDER, 'other' as const);

  it('the amount is the sum of the admitted parts, and the listed lines add up to it', () => {
    fc.assert(
      fc.property(anyLines, matter, fc.boolean(), (lines, m, suit) => {
        const order = surrenderOrder({ matter: m, civilSuitFiled: suit, lines });
        const byHand = lines.reduce((sum, l) => sum + admittedByHand(l), 0);
        expect(order.amountCents).toBe(byHand);
        expect(order.amountCents).toBeGreaterThanOrEqual(0);
        expect(order.lines.reduce((sum, l) => sum + l.admittedCents, 0)).toBe(order.amountCents);
        for (const l of order.lines) expect(l.admittedCents).toBeGreaterThan(0);
        expect(order.lines.map((l) => l.id)).toEqual(lines.filter((l) => admittedByHand(l) > 0).map((l) => l.id));
      }),
      { numRuns: 400 },
    );
  });

  it('R07: with a civil suit filed it is never allowed, whatever the lines say', () => {
    fc.assert(
      fc.property(anyLines, matter, (lines, m) => {
        const order = surrenderOrder({ matter: m, civilSuitFiled: true, lines });
        expect(order.allowed).toBe(false);
        expect(order.reasons).toContain('R07_CIVIL_SUIT_BAR');
      }),
      { numRuns: 300 },
    );
  });

  it('it is allowed exactly when nothing bars it', () => {
    fc.assert(
      fc.property(anyLines, matter, fc.boolean(), (lines, m, suit) => {
        const order = surrenderOrder({ matter: m, civilSuitFiled: suit, lines });
        const byHand = lines.reduce((sum, l) => sum + admittedByHand(l), 0);
        expect(order.allowed).toBe(!suit && m === SURRENDER && byHand > 0);
        expect(order.allowed).toBe(order.reasons.length === 0);
      }),
      { numRuns: 300 },
    );
  });

  it('there is no cap on a surrender, unlike compensation', () => {
    const big = COMPENSATION_CAP_CENTS * 1000; // 1,000 times the compensation cap
    const order = surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines: [answered('l1', big, { position: 'admit' })] });
    expect(order.allowed).toBe(true);
    expect(order.amountCents).toBe(big);
    expect(order.amountCents).toBeGreaterThan(COMPENSATION_CAP_CENTS);
  });

  it('the same lines give the same order, whatever else is in the ledger', () => {
    // The order function never sees a movement, so nothing about the money trail can change it.
    fc.assert(
      fc.property(anyLines, (lines) => {
        const a = surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines });
        const b = surrenderOrder({ matter: SURRENDER, civilSuitFiled: false, lines: [...lines] });
        expect(b).toEqual(a);
      }),
      { numRuns: 100 },
    );
  });
});

describe('compensationOrder: the cap is per complaint (R05)', () => {
  it('awards what is asked up to the cap', () => {
    expect(compensationOrder({ requestedCents: 5_000_000, lossShown: true })).toEqual({ awardableCents: 5_000_000, capped: false, reasons: [] });
  });

  it('caps at KES 100,000 and says so', () => {
    const r = compensationOrder({ requestedCents: COMPENSATION_CAP_CENTS + 1, lossShown: true });
    expect(r.awardableCents).toBe(COMPENSATION_CAP_CENTS);
    expect(r.capped).toBe(true);
    expect(r.reasons).toContain('R05_CAPPED');
  });

  it('awards nothing without a shown loss', () => {
    expect(compensationOrder({ requestedCents: 5_000_000, lossShown: false })).toMatchObject({ awardableCents: 0, reasons: ['R05_NO_LOSS_SHOWN'] });
  });

  it('refuses an amount that is not whole cents', () => {
    expect(() => compensationOrder({ requestedCents: 10.5, lossShown: true })).toThrow(RangeError);
    expect(() => compensationOrder({ requestedCents: -1, lossShown: true })).toThrow(RangeError);
  });

  it('never above the cap, including what was already awarded on the complaint', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
        fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
        fc.boolean(),
        (requestedCents, alreadyAwardedCents, lossShown) => {
          const r = compensationOrder({ requestedCents, lossShown, alreadyAwardedCents });
          expect(r.awardableCents).toBeLessThanOrEqual(COMPENSATION_CAP_CENTS);
          expect(r.awardableCents).toBeGreaterThanOrEqual(0);
          expect(r.awardableCents).toBeLessThanOrEqual(requestedCents);
          if (lossShown) expect(r.awardableCents + Math.min(alreadyAwardedCents, COMPENSATION_CAP_CENTS)).toBeLessThanOrEqual(COMPENSATION_CAP_CENTS);
        },
      ),
      { numRuns: 500 },
    );
  });
});
