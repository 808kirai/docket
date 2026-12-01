import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { duplicateSources, ledgerSummary } from './summary';
import { DOC_ID, OTHER_CASE_ID, admittedByHand, anyLines, anyMovements, answered, claim, move } from './testing';

const ref = (row: number) => `doc:${DOC_ID}#row:${row}`;

describe('ledgerSummary: Brian, KES 45,000 deposit admitted in full (docs/plan.md)', () => {
  // Worked out by hand. KES 45,000 = 4,500,000 cents. One payment in, one claim line, admitted.
  const movements = [move('m1', 'client_to_advocate', 4_500_000, { source_ref: ref(3) })];
  const lines = [answered('l1', 4_500_000, { position: 'admit' }, { source_ref: ref(3) })];
  const summary = ledgerSummary(movements, lines);

  it('layer 1, the money trail: 4,500,000 in, nothing out, 4,500,000 held', () => {
    expect(summary.trail).toEqual({ inCents: 4_500_000, outCents: 0, netHeldCents: 4_500_000 });
  });

  it('layer 2, the claim: all of it admitted', () => {
    expect(summary.claim).toEqual({
      claimedCents: 0, admittedCents: 4_500_000, disputedCents: 0, unansweredCents: 0, totalCents: 4_500_000,
    });
    expect(summary.undisputedCents).toBe(4_500_000);
  });

  it('every figure keeps its source', () => {
    expect(summary.lines).toEqual([
      {
        id: 'l1', description: 'Line l1', status: 'admitted', sourceRef: ref(3),
        totals: { claimedCents: 0, admittedCents: 4_500_000, disputedCents: 0, unansweredCents: 0, totalCents: 4_500_000 },
      },
    ]);
    expect(summary.movements).toEqual([
      { id: 'm1', direction: 'client_to_advocate', amountCents: 4_500_000, occurredOn: '2025-03-04', sourceRef: ref(3) },
    ]);
    expect(summary.possibleDuplicates).toEqual([]);
  });
});

describe('ledgerSummary: Mama Wanjiku, KES 850,000 claimed, KES 600,000 admitted, the rest "fees claimed"', () => {
  // By hand: 850,000 KES = 85,000,000 cents; 600,000 KES = 60,000,000; not admitted 25,000,000.
  const lines = [
    answered('l1', 85_000_000, { position: 'admit_part', admittedCents: 60_000_000, reason: 'fees_claimed' }),
  ];
  const summary = ledgerSummary([move('m1', 'client_to_advocate', 85_000_000)], lines);

  it('splits the claim into what is admitted and what is not', () => {
    expect(summary.claim).toEqual({
      claimedCents: 0, admittedCents: 60_000_000, disputedCents: 25_000_000, unansweredCents: 0, totalCents: 85_000_000,
    });
    expect(summary.undisputedCents).toBe(60_000_000);
  });
});

describe('ledgerSummary: the two layers are kept apart', () => {
  it('money held can be negative and says nothing about what is claimed', () => {
    const summary = ledgerSummary(
      [move('m1', 'client_to_advocate', 100), move('m2', 'advocate_to_third_party', 700)],
      [answered('l1', 5000, { position: 'admit' })],
    );
    expect(summary.trail).toEqual({ inCents: 100, outCents: 700, netHeldCents: -600 });
    expect(summary.undisputedCents).toBe(5000);
  });

  it('all four directions: two in, two out', () => {
    const summary = ledgerSummary(
      [
        move('a', 'client_to_advocate', 1000),
        move('b', 'third_party_to_advocate', 200),
        move('c', 'advocate_to_client', 30),
        move('d', 'advocate_to_third_party', 4),
      ],
      [],
    );
    expect(summary.trail).toEqual({ inCents: 1200, outCents: 34, netHeldCents: 1166 });
  });

  it('an empty ledger is all zeros', () => {
    const summary = ledgerSummary([], []);
    expect(summary.trail).toEqual({ inCents: 0, outCents: 0, netHeldCents: 0 });
    expect(summary.claim.totalCents).toBe(0);
    expect(Object.is(summary.trail.outCents, 0)).toBe(true); // never -0
  });

  it('M5: a disputed line, answered as admitted, moves into the undisputed total', () => {
    const disputed = answered('l1', 4_500_000, { position: 'dispute', reason: 'never_received' });
    expect(ledgerSummary([], [disputed]).undisputedCents).toBe(0);
    expect(ledgerSummary([], [disputed]).claim.disputedCents).toBe(4_500_000);
    const admitted = answered('l1', 4_500_000, { position: 'admit' });
    expect(ledgerSummary([], [admitted]).undisputedCents).toBe(4_500_000);
    expect(ledgerSummary([], [admitted]).claim.disputedCents).toBe(0);
  });

  it('bigint columns given as strings are read as numbers', () => {
    const summary = ledgerSummary(
      [move('m1', 'client_to_advocate', '4500000' as unknown as number)],
      [claim('l1', '4500000' as unknown as number)],
    );
    expect(summary.trail.netHeldCents).toBe(4_500_000);
    expect(summary.claim.claimedCents).toBe(4_500_000);
  });
});

describe('ledgerSummary: refuses what it cannot add up', () => {
  it('rows from more than one case', () => {
    expect(() => ledgerSummary([move('a', 'client_to_advocate', 1), move('b', 'client_to_advocate', 1, { case_id: OTHER_CASE_ID })], [])).toThrow(RangeError);
    expect(() => ledgerSummary([], [claim('a', 1), claim('b', 1, { case_id: OTHER_CASE_ID })])).toThrow(RangeError);
    expect(() => ledgerSummary([move('a', 'client_to_advocate', 1)], [claim('b', 1, { case_id: OTHER_CASE_ID })])).toThrow(RangeError);
  });

  it('a line whose answer does not fit its status', () => {
    expect(() => ledgerSummary([], [claim('a', 100, { status: 'admitted', admitted_cents: 50 })])).toThrow(RangeError);
    expect(() => ledgerSummary([], [claim('a', 100, { status: 'partly_admitted', admitted_cents: 100 })])).toThrow(RangeError);
    expect(() => ledgerSummary([], [claim('a', 100, { status: 'disputed', admitted_cents: 10 })])).toThrow(RangeError);
  });

  it('invalid amounts: zero or negative movement, fractional or unsafe cents', () => {
    expect(() => ledgerSummary([move('a', 'client_to_advocate', 0)], [])).toThrow(RangeError);
    expect(() => ledgerSummary([move('a', 'client_to_advocate', -5)], [])).toThrow(RangeError);
    expect(() => ledgerSummary([move('a', 'client_to_advocate', 10.5)], [])).toThrow(RangeError);
    expect(() => ledgerSummary([], [claim('a', 10.5)])).toThrow(RangeError);
    expect(() => ledgerSummary([], [claim('a', Number.MAX_SAFE_INTEGER), claim('b', 1)])).toThrow(RangeError);
    expect(() => ledgerSummary([move('a', 'client_to_advocate', Number.MAX_SAFE_INTEGER), move('b', 'client_to_advocate', 1)], [])).toThrow(RangeError);
  });
});

describe('ledgerSummary: properties', () => {
  it('the four buckets add up to the total, no bucket is negative, and every figure is a whole number', () => {
    fc.assert(
      fc.property(anyLines, anyMovements, (lines, movements) => {
        const { claim: c, trail } = ledgerSummary(movements, lines);
        expect(c.claimedCents + c.admittedCents + c.disputedCents + c.unansweredCents).toBe(c.totalCents);
        for (const v of Object.values(c)) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(Number.isSafeInteger(v)).toBe(true);
        }
        expect(Number.isSafeInteger(trail.netHeldCents)).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it('the undisputed total is the sum of the admitted parts, and never negative', () => {
    fc.assert(
      fc.property(anyLines, (lines) => {
        const { undisputedCents, claim: c } = ledgerSummary([], lines);
        expect(undisputedCents).toBe(lines.reduce((sum, l) => sum + admittedByHand(l), 0));
        expect(undisputedCents).toBeGreaterThanOrEqual(0);
        expect(undisputedCents).toBe(c.admittedCents);
        expect(undisputedCents).toBeLessThanOrEqual(c.totalCents);
      }),
      { numRuns: 400 },
    );
  });

  it('each line\'s own figures add up to the claim\'s', () => {
    fc.assert(
      fc.property(anyLines, (lines) => {
        const s = ledgerSummary([], lines);
        expect(s.lines.reduce((sum, l) => sum + l.totals.admittedCents, 0)).toBe(s.claim.admittedCents);
        expect(s.lines.reduce((sum, l) => sum + l.totals.totalCents, 0)).toBe(s.claim.totalCents);
      }),
      { numRuns: 200 },
    );
  });

  it('money in, minus money out, is the money held; the order of the movements changes nothing', () => {
    fc.assert(
      fc.property(anyMovements, (movements) => {
        const s = ledgerSummary(movements, []);
        expect(s.trail.inCents - s.trail.outCents).toBe(s.trail.netHeldCents);
        expect(s.trail.inCents).toBeGreaterThanOrEqual(0);
        expect(s.trail.outCents).toBeGreaterThanOrEqual(0);
        const into = (d: string) => d === 'client_to_advocate' || d === 'third_party_to_advocate';
        const byHand = movements.reduce((sum, m) => sum + (into(m.direction) ? Number(m.amount_cents) : -Number(m.amount_cents)), 0);
        expect(s.trail.netHeldCents).toBe(byHand);
        expect(ledgerSummary([...movements].reverse(), []).trail).toEqual(s.trail);
      }),
      { numRuns: 300 },
    );
  });

  it('changing the movements never changes the claim', () => {
    fc.assert(
      fc.property(anyLines, anyMovements, anyMovements, (lines, a, b) => {
        const one = ledgerSummary(a, lines);
        const two = ledgerSummary(b, lines);
        expect(two.claim).toEqual(one.claim);
        expect(two.undisputedCents).toBe(one.undisputedCents);
        expect(two.lines).toEqual(one.lines);
      }),
      { numRuns: 200 },
    );
  });

  it('source references come through unchanged, one per row, in the order given', () => {
    fc.assert(
      fc.property(anyLines, anyMovements, (lines, movements) => {
        const s = ledgerSummary(movements, lines);
        expect(s.movements.map((m) => m.sourceRef)).toEqual(movements.map((m) => m.source_ref));
        expect(s.lines.map((l) => l.sourceRef)).toEqual(lines.map((l) => l.source_ref));
      }),
      { numRuns: 100 },
    );
  });
});

describe('duplicateSources', () => {
  const m = (id: string, sourceRef: string) => ({ id, sourceRef });

  it('lists a statement row that two movements point at', () => {
    expect(duplicateSources([m('a', ref(1)), m('b', ref(2)), m('c', ref(1))])).toEqual([
      { sourceRef: ref(1), movementIds: ['a', 'c'] },
    ]);
  });

  it('lists each such row once, with every movement that uses it, in source order', () => {
    expect(duplicateSources([m('a', ref(5)), m('b', ref(2)), m('c', ref(5)), m('d', ref(2)), m('e', ref(5))])).toEqual([
      { sourceRef: ref(2), movementIds: ['b', 'd'] },
      { sourceRef: ref(5), movementIds: ['a', 'c', 'e'] },
    ]);
  });

  it('is empty when every row is used once, or there are no movements', () => {
    expect(duplicateSources([])).toEqual([]);
    expect(duplicateSources([m('a', ref(1)), m('b', ref(2))])).toEqual([]);
  });

  it('does not flag hand-entered movements, which all share a source word', () => {
    expect(duplicateSources([m('a', 'manual:officer'), m('b', 'manual:officer'), m('c', 'manual:complainant')])).toEqual([]);
  });

  it('does not flag a source that is not a reference at all', () => {
    expect(duplicateSources([m('a', 'whatever'), m('b', 'whatever')])).toEqual([]);
  });

  it('shows up in the summary, and never stops it adding up', () => {
    const s = ledgerSummary(
      [move('a', 'client_to_advocate', 100, { source_ref: ref(1) }), move('b', 'client_to_advocate', 100, { source_ref: ref(1) })],
      [],
    );
    expect(s.possibleDuplicates).toEqual([{ sourceRef: ref(1), movementIds: ['a', 'b'] }]);
    expect(s.trail.netHeldCents).toBe(200); // a flag for an officer, never a refusal
  });

  it('one claim split over several ledger lines is not a duplicate: only movements are looked at', () => {
    const lines = [
      answered('l1', 1000, { position: 'admit' }, { source_ref: ref(1) }),
      answered('l2', 2000, { position: 'admit' }, { source_ref: ref(1) }),
    ];
    const s = ledgerSummary([move('a', 'client_to_advocate', 3000, { source_ref: ref(1) })], lines);
    expect(s.possibleDuplicates).toEqual([]);
    expect(s.undisputedCents).toBe(3000);
  });

  describe('properties', () => {
    const docRef = fc.integer({ min: 1, max: 6 }).map(ref);
    const refs = fc.array(fc.oneof(docRef, fc.constant('manual:officer')), { maxLength: 30 });
    const withIds = (list: string[]) => list.map((sourceRef, i) => ({ id: `m${i}`, sourceRef }));

    it('a row is listed exactly when two or more movements use it, with exactly those movements', () => {
      fc.assert(
        fc.property(refs, (list) => {
          const found = duplicateSources(withIds(list));
          const expected = new Map<string, string[]>();
          withIds(list).forEach((x) => {
            if (!x.sourceRef.startsWith('doc:')) return;
            expected.set(x.sourceRef, [...(expected.get(x.sourceRef) ?? []), x.id]);
          });
          const want = [...expected.entries()].filter(([, ids]) => ids.length > 1);
          expect(found.map((d) => d.sourceRef).sort()).toEqual(want.map(([r]) => r).sort());
          for (const d of found) {
            expect(d.movementIds.length).toBeGreaterThan(1);
            expect(d.movementIds).toEqual(expected.get(d.sourceRef));
          }
        }),
        { numRuns: 300 },
      );
    });

    it('the same rows in another order give the same flags', () => {
      fc.assert(
        fc.property(refs, fc.integer({ min: 0, max: 1000 }), (list, seed) => {
          const items = withIds(list);
          const rotated = [...items.slice(seed % (items.length || 1)), ...items.slice(0, seed % (items.length || 1))];
          const key = (d: { sourceRef: string; movementIds: string[] }) => `${d.sourceRef}:${[...d.movementIds].sort().join(',')}`;
          expect(duplicateSources(rotated).map(key)).toEqual(duplicateSources(items).map(key));
        }),
        { numRuns: 200 },
      );
    });

    it('rows that are all different are never flagged', () => {
      fc.assert(
        fc.property(fc.uniqueArray(fc.integer({ min: 1, max: 500 }), { maxLength: 30 }), (rows) => {
          expect(duplicateSources(withIds(rows.map(ref)))).toEqual([]);
        }),
        { numRuns: 100 },
      );
    });
  });
});
