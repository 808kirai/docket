import { connection } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { deadlineExpiresAt } from '../rules/index';
import { loadRespondPage } from './page-data';
import type { Rest } from './rest';
import { hashToken } from './token';

// The page waits for the request before it reads the clock (cacheComponents). Outside Next there is no request, so
// the test replaces connection() with a stub and checks that it is called exactly when no time is passed in.
vi.mock('next/server', () => ({ connection: vi.fn(async () => {}) }));

const SECRET = 's'.repeat(40);
const CASE = '55555555-5555-4555-8555-555555555555';
const LINE_A = '11111111-1111-4111-8111-111111111111';
const LINE_B = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'a'.repeat(43);
const NOW = new Date('2026-12-10T08:00:00Z');

function rest(options: { link?: Record<string, unknown> | null; lines?: Record<string, unknown>[]; lastDay?: string | null } = {}): Rest {
  return {
    async select(table, query) {
      if (table === 'advocate_links') {
        if (options.link === null) return [];
        expect(query).toContain(`token_hash=eq.${hashToken(TOKEN, SECRET)}`);
        return [options.link ?? { id: 'l', case_id: CASE, advocate_id: 'a', expires_at: '2026-12-13T08:00:00Z', used_at: null, revoked_at: null }];
      }
      if (table === 'ledger_lines') return options.lines ?? [];
      if (table === 'deadlines') return options.lastDay ? [{ last_day: options.lastDay }] : [];
      return [];
    },
    async insert() { throw new Error('the page never writes'); },
    async rpc() { throw new Error('the page never writes'); },
  };
}

const config = { secret: SECRET, now: () => NOW };
const lines = [
  { id: LINE_A, description: 'Payment one', amount_cents: 60_000_000 },
  { id: LINE_B, description: 'Payment two', amount_cents: 25_000_000 },
];

describe('the answer page', () => {
  it('shows the open payments and the last day from the notice', async () => {
    const page = await loadRespondPage(rest({ lines, lastDay: '2026-12-14' }), config, TOKEN, NOW);
    expect(page).toEqual({
      state: 'open', caseId: CASE,
      lines: [{ id: LINE_A, description: 'Payment one', amountCents: 60_000_000 }, { id: LINE_B, description: 'Payment two', amountCents: 25_000_000 }],
      lastDay: '2026-12-14', pastLastDay: false,
    });
  });

  it('says the last day has passed, from the same rule the database uses', async () => {
    const lastDay = '2026-12-09';
    expect(deadlineExpiresAt(lastDay) < NOW.toISOString()).toBe(true);
    const page = await loadRespondPage(rest({ lines, lastDay }), config, TOKEN, NOW);
    expect(page).toMatchObject({ state: 'open', pastLastDay: true });
  });

  it('has no last day when the notice has no deadline row', async () => {
    const page = await loadRespondPage(rest({ lines }), config, TOKEN, NOW);
    expect(page).toMatchObject({ state: 'open', lastDay: null, pastLastDay: false });
  });

  it('shows the state of a link that cannot be used, and no payments', async () => {
    expect(await loadRespondPage(rest({ link: null }), config, TOKEN, NOW)).toEqual({ state: 'unknown' });
    for (const [used, revoked, state] of [
      ['2026-12-10T07:00:00Z', null, 'used'],
      [null, '2026-12-10T07:00:00Z', 'revoked'],
    ] as const) {
      const page = await loadRespondPage(rest({ link: { id: 'l', case_id: CASE, advocate_id: 'a', expires_at: '2026-12-13T08:00:00Z', used_at: used, revoked_at: revoked } }), config, TOKEN, NOW);
      expect(page).toEqual({ state });
    }
    const expired = await loadRespondPage(rest({ link: { id: 'l', case_id: CASE, advocate_id: 'a', expires_at: '2026-12-09T08:00:00Z', used_at: null, revoked_at: null } }), config, TOKEN, NOW);
    expect(expired).toEqual({ state: 'expired' });
  });

  it('says there is nothing left to answer when every line is already settled', async () => {
    expect(await loadRespondPage(rest({ lines: [] }), config, TOKEN, NOW)).toEqual({ state: 'nothing', caseId: CASE });
  });

  it('never reads a token of the wrong shape, and never writes', async () => {
    expect(await loadRespondPage(rest(), config, 'short', NOW)).toEqual({ state: 'unknown' });
  });
});

describe('reading the clock while the request is live', () => {
  const fake = (): Rest => ({
    async select(table) {
      if (table === 'advocate_links') return [{ id: 'l', case_id: CASE, advocate_id: 'a', expires_at: '2026-12-13T08:00:00Z', used_at: null, revoked_at: null }];
      if (table === 'ledger_lines') return lines;
      if (table === 'deadlines') return [{ last_day: '2026-12-14' }];
      return [];
    },
    async insert() { throw new Error('the page never writes'); },
    async rpc() { throw new Error('the page never writes'); },
  });

  it('waits for the request when no time is passed in', async () => {
    vi.mocked(connection).mockClear();
    const page = await loadRespondPage(fake(), config, TOKEN);
    expect(connection).toHaveBeenCalledTimes(1);
    expect(page.state).toBe('open');
  });

  it('does not wait when the time is passed in, as the tests do', async () => {
    vi.mocked(connection).mockClear();
    await loadRespondPage(fake(), config, TOKEN, NOW);
    expect(connection).not.toHaveBeenCalled();
  });
});

describe('the queries the page sends', () => {
  function recording(lines: Record<string, unknown>[], lastDay: string | null) {
    const sent: { table: string; query: string }[] = [];
    const fake: Rest = {
      async select(table, query) {
        sent.push({ table, query });
        if (table === 'advocate_links') return [{ id: 'l', case_id: CASE, advocate_id: 'a', expires_at: '2026-12-13T08:00:00Z', used_at: null, revoked_at: null }];
        if (table === 'ledger_lines') return lines;
        if (table === 'deadlines') return lastDay ? [{ last_day: lastDay }] : [];
        return [];
      },
      async insert() { throw new Error('the page never writes'); },
      async rpc() { throw new Error('the page never writes'); },
    };
    return { fake, sent };
  }

  it('reads only this case, and only the claimed and unanswered lines, oldest first', async () => {
    const { fake, sent } = recording(lines, '2026-12-14');
    await loadRespondPage(fake, config, TOKEN, NOW);
    expect(sent.find((s) => s.table === 'ledger_lines')!.query).toBe(
      `select=id,description,amount_cents&case_id=eq.${CASE}&status=in.(claimed,unanswered)&order=created_at.asc,id.asc`,
    );
  });

  it('reads the last day only from the advocate response deadline that is open or overdue', async () => {
    const { fake, sent } = recording(lines, '2026-12-14');
    await loadRespondPage(fake, config, TOKEN, NOW);
    expect(sent.find((s) => s.table === 'deadlines')!.query).toBe(
      `select=last_day&case_id=eq.${CASE}&kind=eq.advocate_response&status=in.(open,overdue)&order=created_at.desc&limit=1`,
    );
  });

  it('a payment amount that is not a whole number of cents is a database failure, never shown', async () => {
    const { fake } = recording([{ id: LINE_A, description: 'Payment one', amount_cents: 12.5 }], null);
    await expect(loadRespondPage(fake, config, TOKEN, NOW)).rejects.toMatchObject({ code: 'db_failed' });
  });
});
