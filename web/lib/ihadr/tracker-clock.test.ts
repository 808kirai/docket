// The instant the missed check uses comes from the database's demo clock: real now plus the offset when the clock is
// on; real now otherwise, and when there is no row or the clock cannot be read.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { loadEffectiveNow } from './tracker';

const DAY_MS = 86_400_000;
const REAL = new Date('2026-12-10T06:00:00Z');

function fakeRest(rows: Record<string, unknown>[] | Error) {
  const queries: string[] = [];
  const rest: Rest = {
    async select(table, query) {
      queries.push(`${table}?${query}`);
      if (rows instanceof Error) throw rows;
      return rows;
    },
    async insert() { throw new Error('the clock is only read'); },
    async rpc() { throw new Error('the clock is only read'); },
  };
  return { rest, queries };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('loadEffectiveNow', () => {
  it('with the demo clock on and an offset of 42 days, the instant is the real now plus 42 days', async () => {
    const { rest } = fakeRest([{ demo_clock_enabled: true, demo_offset_days: 42 }]);
    expect(await loadEffectiveNow(rest, REAL)).toBe(new Date(REAL.getTime() + 42 * DAY_MS).toISOString());
  });

  it('with the clock off, a stored offset does not count: the real now', async () => {
    const { rest } = fakeRest([{ demo_clock_enabled: false, demo_offset_days: 42 }]);
    expect(await loadEffectiveNow(rest, REAL)).toBe(REAL.toISOString());
  });

  it('with no row, the real now', async () => {
    const { rest } = fakeRest([]);
    expect(await loadEffectiveNow(rest, REAL)).toBe(REAL.toISOString());
  });

  it('asks the database for both columns of the one timer_state row', async () => {
    const { rest, queries } = fakeRest([{ demo_clock_enabled: true, demo_offset_days: 1 }]);
    await loadEffectiveNow(rest, REAL);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('timer_state?');
    expect(queries[0]).toContain('demo_clock_enabled');
    expect(queries[0]).toContain('demo_offset_days');
    expect(queries[0]).toContain('limit=1');
  });

  it('if the clock cannot be read, the real now is used, the failure is logged, and nothing is thrown', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rest } = fakeRest(new Error('database text that must not be logged'));
    expect(await loadEffectiveNow(rest, REAL)).toBe(REAL.toISOString());
    expect(logged).toHaveBeenCalledWith('settlement: the demo clock could not be read; the real clock is used');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('database text');
  });
});
