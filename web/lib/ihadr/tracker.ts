// The settlement tracker on the officer's case page: the instalments of the case's settlement, as the officer sees
// them. The reads are the officer's own (the read policies apply). Amounts come from integer cents through formatKsh;
// dates are shown in Africa/Nairobi. A missed instalment is the database's rule (0012), repeated here only to say so.
import type { Rest } from '../advocate-link/rest';
import { effectiveNow, type DemoClock } from '../clock';
import { APP_SETTINGS } from '../config/app-settings';
import { formatNairobiDate } from '../format/nairobi';
import { formatKsh } from '../money/display';
import { selectAll } from '../officer/upload-state';
import { isMissed } from './instalments';

/** The demo clock as the database holds it (timer_state, readable by staff). Off when there is no row. */
export async function loadDemoClock(rest: Rest): Promise<DemoClock> {
  const [row] = await rest.select('timer_state', 'select=demo_clock_enabled,demo_offset_days&limit=1');
  return { enabled: row?.demo_clock_enabled === true, offsetDays: Number(row?.demo_offset_days ?? 0) };
}

/**
 * The instant the missed check uses: the real time plus the demo offset when the demo clock is on. That is the clock
 * the database's reopen uses. If the clock cannot be read, the real time is used, the failure is logged, and the rows stay.
 */
export async function loadEffectiveNow(rest: Rest, realNow: Date): Promise<string> {
  try {
    return effectiveNow(realNow, await loadDemoClock(rest)).toISOString();
  } catch {
    console.error('settlement: the demo clock could not be read; the real clock is used');
    return realNow.toISOString();
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface InstalmentRow {
  id: string;
  amount_cents: number | string;
  due_at: string;
  paid_at: string | null;
  confirmed_by: string | null;
}

/** What the page says after a confirm: confirmed, or the code of the refusal. */
export type SettleStatus = { kind: 'confirmed' } | { kind: 'error'; code: string };

const SETTLE_CODES = ['payment_not_confirmed_by_officer', 'paid_instalment_is_final', 'already_confirmed', 'bad_request', 'forbidden', 'db_failed'] as const;

/** The `settle` query value a confirm was sent back with, or null when it is not one of ours. */
export function settleStatusOf(value: string | undefined): SettleStatus | null {
  if (value === 'confirmed') return { kind: 'confirmed' };
  if (value !== undefined && (SETTLE_CODES as readonly string[]).includes(value)) return { kind: 'error', code: value };
  return null;
}

export interface TrackerLine {
  id: string;
  amountText: string;
  dueText: string;
  paid: boolean;
  /** The officer who confirmed the payment, by name; null when unpaid or the name is not readable. */
  confirmedBy: string | null;
}

export interface TrackerView {
  lines: TrackerLine[];
  /** True when the case is reopened and an unpaid instalment is past its missed instant: the notice is shown. */
  missed: boolean;
}

/** The view of the instalments. Pure: the clock and the names are passed in. */
export function trackerView(
  rows: readonly InstalmentRow[],
  input: { now: string; reopened: boolean; graceDays: number; names: ReadonlyMap<string, string> },
): TrackerView {
  const lines = rows.map((row) => ({
    id: row.id,
    amountText: formatKsh(Number(row.amount_cents)),
    dueText: formatNairobiDate(row.due_at),
    paid: row.paid_at !== null,
    confirmedBy: row.confirmed_by === null ? null : (input.names.get(row.confirmed_by) ?? null),
  }));
  const missed = input.reopened && rows.some((row) => isMissed({ dueAt: row.due_at, paidAt: row.paid_at }, input.now, input.graceDays));
  return { lines, missed };
}

/** The instalments of the case's settlement (the first one, in due order) and the names of who confirmed them. */
export async function loadSettlementRows(rest: Rest, caseId: string): Promise<{ rows: InstalmentRow[]; names: Map<string, string> } | null> {
  if (!UUID.test(caseId)) return null;
  const settlements = await rest.select('settlements', `select=id&case_id=eq.${caseId}&order=created_at.asc,id.asc&limit=1`);
  const settlementId = settlements[0]?.id;
  if (typeof settlementId !== 'string' || !UUID.test(settlementId)) return null;
  const raw = await selectAll(
    rest,
    'instalments',
    `select=id,amount_cents,due_at,paid_at,confirmed_by&settlement_id=eq.${settlementId}&order=due_at.asc,id.asc`,
  );
  const rows: InstalmentRow[] = raw.map((row) => ({
    id: String(row.id),
    amount_cents: row.amount_cents as number | string,
    due_at: String(row.due_at),
    paid_at: typeof row.paid_at === 'string' ? row.paid_at : null,
    confirmed_by: typeof row.confirmed_by === 'string' && UUID.test(row.confirmed_by) ? row.confirmed_by : null,
  }));
  const ids = [...new Set(rows.map((row) => row.confirmed_by).filter((id): id is string => id !== null))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const people = await rest.select('users', `select=id,full_name&id=in.(${ids.join(',')})`);
    for (const person of people) {
      if (typeof person.id === 'string' && typeof person.full_name === 'string') names.set(person.id, person.full_name);
    }
  }
  return { rows, names };
}

/** The tracker for a case in settlement or reopened; null for any other case (the panel is not shown). */
export function trackerFor(
  loaded: { rows: InstalmentRow[]; names: Map<string, string> } | null,
  status: string,
  now: string,
): TrackerView | null {
  if (loaded === null || (status !== 'settlement_tracking' && status !== 'reopened')) return null;
  return trackerView(loaded.rows, {
    now,
    reopened: status === 'reopened',
    graceDays: APP_SETTINGS.instalmentGraceDays,
    names: loaded.names,
  });
}
