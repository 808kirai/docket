// Ledger service types (WP9). Row shapes are what the database holds; the rules module (lib/rules)
// has its own camelCase shapes, and rows.ts converts between them. All money is integer cents.
//
// The two layers (Fix 1 in docs/legal-rules.md), in Python terms:
//   Layer 1, the money trail:   a list of (direction, amount) tuples. What moved, which way.
//                               Summed to "money held". It can be negative, and it is evidence.
//   Layer 2, the claim lines:   a list of dicts with a status. What is claimed, and how much of it
//                               the advocate admits. Only these feed the s.53(6B) surrender order.
// The trail never feeds the order: no function that makes an order takes movements.
import type {
  FlowDirection, LedgerTotals, LineStatus, NotAdmittedReason,
} from '../rules/types';

/** A bigint column. Supabase hands it over as a number, a raw Postgres driver as a string. */
export type BigintColumn = number | string;

/** A row of public.money_movements (layer 1). Append-only: officers add rows, nobody edits them. */
export interface MovementRow {
  id: string;
  case_id: string;
  transaction_id: string | null; // null: entered by hand
  direction: FlowDirection;
  amount_cents: BigintColumn; // always positive; the direction gives the sign
  occurred_on: string; // 'YYYY-MM-DD'
  source_ref: string; // 'doc:<document id>#row:<n>' or 'manual:<who>'
  entered_by: string | null;
}

/** A row of public.ledger_lines (layer 2). */
export interface LineRow {
  id: string;
  case_id: string;
  transaction_id: string | null;
  description: string;
  amount_cents: BigintColumn;
  status: LineStatus;
  admitted_cents: BigintColumn | null;
  not_admitted_reason: NotAdmittedReason | null;
  source_ref: string;
}

/** What an officer inserts for a movement. Mirrors the columns granted in migration 0006. */
export interface NewMovement {
  case_id: string;
  transaction_id: string | null;
  direction: FlowDirection;
  amount_cents: number;
  occurred_on: string;
  source_ref: string;
  entered_by: string;
}

/** What an officer inserts for a claim line. A new line is always 'claimed', so status is not here. */
export interface NewClaimLine {
  case_id: string;
  transaction_id: string | null;
  description: string;
  amount_cents: number;
  source_ref: string;
}

/** The columns the advocate's answer changes. Only the server may write them (migration 0006). */
export interface LineUpdate {
  status: LineStatus;
  admitted_cents: number | null;
  not_admitted_reason: NotAdmittedReason | null;
}

/** The advocate's position on one line (public.response_position). */
export type AnswerPosition = 'admit' | 'admit_part' | 'dispute';

/** A statement row's number used by more than one movement. A flag for an officer, never a refusal. */
export interface DuplicateSource {
  sourceRef: string;
  movementIds: string[];
}

export interface LineSummary {
  id: string;
  description: string;
  status: LineStatus;
  sourceRef: string;
  /** This line's own figures, worked out by the rules module: admitted part, the rest, the whole. */
  totals: LedgerTotals;
}

export interface MovementSummary {
  id: string;
  direction: FlowDirection;
  amountCents: number;
  occurredOn: string;
  sourceRef: string;
}

export interface LedgerSummary {
  /** Layer 1. In, out and net are all worked out by netHeldCents. Net can be negative. */
  trail: { inCents: number; outCents: number; netHeldCents: number };
  /** Layer 2. Worked out by ledgerTotals. No bucket is ever negative. */
  claim: LedgerTotals;
  /** What the advocate admits: the claim's admitted total. The only figure s.53(6B) uses. */
  undisputedCents: number;
  lines: LineSummary[];
  movements: MovementSummary[];
  /** Statement rows counted by more than one movement: "possible duplicate" for the officer. */
  possibleDuplicates: DuplicateSource[];
}
