// The officer's "Settlement agreed" form, checked before anything is saved. Every amount is typed by the officer in
// whole shillings and turned into integer cents by the one KES parser. Nothing here suggests or computes an amount:
// the total is only the sum of the instalments the officer entered, in integer cents. Due dates are the officer's
// last day to pay; the instant is 00:00 Nairobi the day after it (deadlineExpiresAt, as every deadline here).
import { parseKesToCents } from '../money/kes';
import { deadlineExpiresAt } from '../rules';

export const SETTLEMENT_TERMS_MAX = 2000;

export interface InstalmentInput {
  /** As typed: "15,000" or "KES 15,000" (no cents). */
  amountText: string;
  /** The last day to pay, 'YYYY-MM-DD' (Nairobi). */
  lastDay: string;
}

export interface PlannedInstalment {
  amountCents: number;
  dueAt: string;
}

export type SettlementPlan =
  | { ok: true; terms: string; totalCents: number; instalments: PlannedInstalment[] }
  | { ok: false; errors: string[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function planSettlement(input: { terms: string; instalments: readonly InstalmentInput[] }): SettlementPlan {
  const errors: string[] = [];
  const terms = input.terms.trim();
  if (terms === '') errors.push('terms_required');
  if (terms.length > SETTLEMENT_TERMS_MAX) errors.push('terms_too_long');

  // A row with both boxes empty is not a row. A row with one box filled is an error, not a guess.
  const rows = input.instalments.filter((row) => row.amountText.trim() !== '' || row.lastDay.trim() !== '');
  if (rows.length === 0) errors.push('no_instalments');

  const planned: PlannedInstalment[] = [];
  for (const row of rows) {
    const amount = row.amountText.trim();
    const day = row.lastDay.trim();
    const cents = amount === '' ? null : parseKesToCents(amount);
    if (cents === null || cents <= 0) {
      errors.push('bad_amount');
    } else if (cents % 100 !== 0) {
      errors.push('not_whole_shillings');
    }
    if (!isRealDate(day)) errors.push('bad_date');
    if (cents !== null && cents > 0 && cents % 100 === 0 && isRealDate(day)) {
      planned.push({ amountCents: cents, dueAt: deadlineExpiresAt(day) });
    }
  }

  if (errors.length > 0) return { ok: false, errors: [...new Set(errors)] };
  const totalCents = planned.reduce((sum, row) => sum + row.amountCents, 0);
  if (!Number.isSafeInteger(totalCents)) return { ok: false, errors: ['bad_amount'] };
  return { ok: true, terms, totalCents, instalments: planned };
}
