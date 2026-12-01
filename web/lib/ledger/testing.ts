// Builders for the ledger tests only. Nothing in the app imports this file.
import fc from 'fast-check';
import type { FlowDirection } from '../rules/types';
import { applyAnswer } from './lines';
import type { Answer } from './lines';
import { FLOW_DIRECTIONS } from './rows';
import type { LineRow, MovementRow } from './types';

export const CASE_ID = '11111111-2222-4333-8444-555555555555';
export const OTHER_CASE_ID = '99999999-2222-4333-8444-555555555555';
export const OFFICER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
export const DOC_ID = '7f3a9c52-1b4e-4d8a-9e60-2c5f8a1d3b70';

export const move = (
  id: string,
  direction: FlowDirection,
  amount: number,
  extra: Partial<MovementRow> = {},
): MovementRow => ({
  id,
  case_id: CASE_ID,
  transaction_id: null,
  direction,
  amount_cents: amount,
  occurred_on: '2025-03-04',
  source_ref: 'manual:officer',
  entered_by: OFFICER_ID,
  ...extra,
});

/** A claim line as the database holds it: claimed until answered. */
export const claim = (id: string, amount: number, extra: Partial<LineRow> = {}): LineRow => ({
  id,
  case_id: CASE_ID,
  transaction_id: null,
  description: `Line ${id}`,
  amount_cents: amount,
  status: 'claimed',
  admitted_cents: null,
  not_admitted_reason: null,
  source_ref: 'manual:complainant',
  ...extra,
});

/** A claim line with the advocate's answer applied, the way the server writes it. */
export const answered = (id: string, amount: number, answer: Answer, extra: Partial<LineRow> = {}): LineRow =>
  claim(id, amount, { ...applyAnswer({ amount_cents: amount }, answer), ...extra });

// ---- generators for property tests ----

const amount = fc.integer({ min: 0, max: 10_000_000_000 });

/** One claim line in any state the database allows: claimed, unanswered, or answered any way. */
export const anyLine = (id: string): fc.Arbitrary<LineRow> =>
  amount.chain((a) =>
    fc.oneof(
      fc.constant(claim(id, a)),
      fc.constant(claim(id, a, { status: 'unanswered' })),
      fc.constant(answered(id, a, { position: 'admit' })),
      fc.constant(answered(id, a, { position: 'dispute' })),
      a >= 2
        ? fc.integer({ min: 1, max: a - 1 }).map((part) => answered(id, a, { position: 'admit_part', admittedCents: part }))
        : fc.constant(answered(id, a, { position: 'dispute' })),
    ),
  );

export const anyLines: fc.Arbitrary<LineRow[]> = fc
  .integer({ min: 0, max: 12 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => anyLine(`l${i}`))));

export const anyMovements: fc.Arbitrary<MovementRow[]> = fc.array(
  fc.record({
    direction: fc.constantFrom(...FLOW_DIRECTIONS),
    amount: fc.integer({ min: 1, max: 10_000_000_000 }),
    row: fc.integer({ min: 1, max: 40 }),
    manual: fc.boolean(),
  }),
  { maxLength: 25 },
).map((items) =>
  items.map((m, i) =>
    move(`m${i}`, m.direction, m.amount, {
      source_ref: m.manual ? 'manual:officer' : `doc:${DOC_ID}#row:${m.row}`,
    }),
  ),
);

/** What the advocate admits on a line, worked out here by hand, to check the code against. */
export const admittedByHand = (line: LineRow): number =>
  line.status === 'admitted'
    ? Number(line.amount_cents)
    : line.status === 'partly_admitted'
      ? Number(line.admitted_cents)
      : 0;
