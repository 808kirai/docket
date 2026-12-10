// The settlement tracker's view: amounts through formatKsh, dates in Africa/Nairobi, paid or not, who confirmed, and
// the missed notice only on a reopened case with an unpaid instalment past its missed instant.
import { describe, expect, it } from 'vitest';
import { effectiveNow } from '../clock';
import { settleStatusOf, trackerFor, trackerView, type InstalmentRow } from './tracker';

const OFFICER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const names = new Map([[OFFICER, 'Achieng Otieno']]);

const paid: InstalmentRow = { id: 'i1', amount_cents: 15_000_000, due_at: '2026-12-02T21:00:00Z', paid_at: '2026-12-01T08:00:00Z', confirmed_by: OFFICER };
const unpaid: InstalmentRow = { id: 'i2', amount_cents: 2_550_050, due_at: '2026-12-09T21:00:00Z', paid_at: null, confirmed_by: null };

describe('the instalment lines', () => {
  it('show the amount with formatKsh, the due date in Nairobi, paid or not, and who confirmed', () => {
    const view = trackerView([paid, unpaid], { now: '2026-12-05T06:00:00Z', reopened: false, graceDays: 0, names });
    expect(view.lines).toEqual([
      { id: 'i1', amountText: 'KSh 150,000', dueText: '2026-12-03', paid: true, confirmedBy: 'Achieng Otieno' },
      { id: 'i2', amountText: 'KSh 25,500.50', dueText: '2026-12-10', paid: false, confirmedBy: null },
    ]);
  });

  it('a confirmer whose name is not readable is shown with no name', () => {
    const view = trackerView([{ ...paid, confirmed_by: 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee' }], { now: '2026-12-05T06:00:00Z', reopened: false, graceDays: 0, names });
    expect(view.lines[0]!.confirmedBy).toBeNull();
  });
});

describe('the missed notice', () => {
  it('shows only on a reopened case with an unpaid instalment past its missed instant', () => {
    const overdue = { now: '2026-12-11T06:00:00Z', graceDays: 0, names };
    expect(trackerView([unpaid], { ...overdue, reopened: true }).missed).toBe(true);
  });

  it('is not shown while the case is still in settlement, even when an instalment is past due', () => {
    expect(trackerView([unpaid], { now: '2026-12-11T06:00:00Z', reopened: false, graceDays: 0, names }).missed).toBe(false);
  });

  it('is not shown when the unpaid instalment is not yet past its missed instant (grace days)', () => {
    expect(trackerView([unpaid], { now: '2026-12-11T06:00:00Z', reopened: true, graceDays: 5, names }).missed).toBe(false);
  });

  it('is not shown when every instalment is paid', () => {
    expect(trackerView([paid], { now: '2026-12-11T06:00:00Z', reopened: true, graceDays: 0, names }).missed).toBe(false);
  });
});

describe('the tracker is shown only for a case in settlement or reopened', () => {
  const loaded = { rows: [paid, unpaid], names };
  const now = '2026-12-11T06:00:00Z';

  it('a case in settlement_tracking or reopened gets a view', () => {
    expect(trackerFor(loaded, 'settlement_tracking', now)).not.toBeNull();
    expect(trackerFor(loaded, 'reopened', now)).not.toBeNull();
  });

  it('any other status gets none, and so does a case with no settlement', () => {
    expect(trackerFor(loaded, 'received', now)).toBeNull();
    expect(trackerFor(null, 'settlement_tracking', now)).toBeNull();
  });
});

describe('the settle code a confirm is sent back with', () => {
  it('confirmed is a result; a known refusal is its code; anything else is no status at all', async () => {
    expect(settleStatusOf('confirmed')).toEqual({ kind: 'confirmed' });
    expect(settleStatusOf('payment_not_confirmed_by_officer')).toEqual({ kind: 'error', code: 'payment_not_confirmed_by_officer' });
    expect(settleStatusOf('paid_instalment_is_final')).toEqual({ kind: 'error', code: 'paid_instalment_is_final' });
    expect(settleStatusOf('DROP TABLE')).toBeNull();
    expect(settleStatusOf(undefined)).toBeNull();
  });
});

describe('the missed check uses the same clock as the database reopen', () => {
  // Due 30 days after the real now: not missed by the real clock. A 42-day demo skip moves the clock past it.
  const real = new Date('2026-12-10T06:00:00Z');
  const due = new Date(real.getTime() + 30 * 86_400_000).toISOString();
  const instalment: InstalmentRow = { id: 'i9', amount_cents: 1000, due_at: due, paid_at: null, confirmed_by: null };
  const loaded = { rows: [instalment], names: new Map<string, string>() };

  it('the real clock says not missed, the demo clock after a 42-day skip says missed', () => {
    const clock = { enabled: true, offsetDays: 42 };
    const realView = trackerFor(loaded, 'reopened', real.toISOString());
    const demoView = trackerFor(loaded, 'reopened', effectiveNow(real, clock).toISOString());
    expect(realView?.missed).toBe(false);
    expect(demoView?.missed).toBe(true);
  });

  it('with the demo clock off, a stored offset does not count', () => {
    const clock = { enabled: false, offsetDays: 42 };
    expect(trackerFor(loaded, 'reopened', effectiveNow(real, clock).toISOString())?.missed).toBe(false);
  });
});
