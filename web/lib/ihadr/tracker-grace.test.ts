// The grace days from APP_SETTINGS are used by the missed check: an instalment inside the grace period is not missed.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/app-settings', () => ({ APP_SETTINGS: { instalmentGraceDays: 5 } }));

import { trackerFor, type InstalmentRow } from './tracker';

const DAY = 86_400_000;
const now = '2026-12-20T06:00:00Z';
const row = (daysOverdue: number): InstalmentRow => ({
  id: `d${daysOverdue}`, amount_cents: 1000, due_at: new Date(Date.parse(now) - daysOverdue * DAY).toISOString(), paid_at: null, confirmed_by: null,
});

describe('the grace days in the missed check', () => {
  it('an instalment two days overdue, inside the 5 grace days, is not missed', () => {
    expect(trackerFor({ rows: [row(2)], names: new Map() }, 'reopened', now)?.missed).toBe(false);
  });

  it('an instalment past the grace days is missed', () => {
    expect(trackerFor({ rows: [row(6)], names: new Map() }, 'reopened', now)?.missed).toBe(true);
  });
});
