import { describe, expect, it, vi } from 'vitest';
import { loadRespondPage } from './page-data';
import type { Rest } from './rest';

// The late-reply notice follows the demo clock, as the officer's view and the database do. Outside Next there is no
// request, so connection() is a stub; the real clock is fixed with fake timers.
vi.mock('next/server', () => ({ connection: vi.fn(async () => {}) }));

const SECRET = 's'.repeat(40);
const CASE = '55555555-5555-4555-8555-555555555555';
const TOKEN = 'a'.repeat(43);
const REAL_NOW = new Date('2026-12-16T08:00:00Z');
const LAST_DAY = '2026-12-18';

function rest(clock: { enabled: boolean; offsetDays: number } | 'broken'): Rest {
  return {
    async select(table) {
      if (table === 'advocate_links') {
        return [{ id: 'l', case_id: CASE, advocate_id: 'a', expires_at: '2026-12-20T08:00:00Z', used_at: null, revoked_at: null }];
      }
      if (table === 'ledger_lines') return [{ id: '11111111-1111-4111-8111-111111111111', description: 'Deposit', amount_cents: 4_500_000 }];
      if (table === 'deadlines') return [{ last_day: LAST_DAY }];
      if (table === 'timer_state') {
        if (clock === 'broken') throw new Error('no clock');
        return [{ demo_clock_enabled: clock.enabled, demo_offset_days: clock.offsetDays }];
      }
      return [];
    },
    async insert() { throw new Error('the page never writes'); },
    async rpc() { throw new Error('the page never writes'); },
  };
}

const config = { secret: SECRET, now: () => REAL_NOW };

async function pastLastDay(clock: { enabled: boolean; offsetDays: number } | 'broken'): Promise<boolean> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(REAL_NOW);
  try {
    const page = await loadRespondPage(rest(clock), config, TOKEN);
    if (page.state !== 'open') throw new Error(`expected an open page, got ${page.state}`);
    return page.pastLastDay;
  } finally {
    vi.useRealTimers();
  }
}

describe('the late-reply notice on the advocate page', () => {
  it('shows when the demo clock has moved past the last day, though real time has not', async () => {
    expect(await pastLastDay({ enabled: true, offsetDays: 15 })).toBe(true);
  });

  it('does not show while the demo clock is still before the last day', async () => {
    expect(await pastLastDay({ enabled: true, offsetDays: 0 })).toBe(false);
  });

  it('ignores an offset when the demo clock is off', async () => {
    expect(await pastLastDay({ enabled: false, offsetDays: 15 })).toBe(false);
  });

  it('falls back to real time when the demo clock cannot be read', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await pastLastDay('broken')).toBe(false);
    quiet.mockRestore();
  });
});
