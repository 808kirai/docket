import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { LinkError } from './errors';
import { issueLink, readLink, stateAt, submitAnswer } from './link';
import type { Rest } from './rest';
import { hashToken } from './token';

const SECRET = 's'.repeat(40);
const CASE = '55555555-5555-4555-8555-555555555555';
const ADVOCATE = '66666666-6666-4666-8666-666666666666';
const L1 = '11111111-1111-4111-8111-111111111111';
const L2 = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-10T08:00:00Z');

/** A Rest double that records every call and answers from `rows` and `rpcResult`. */
function fakeRest(options: { rows?: Record<string, unknown>[]; lines?: Record<string, unknown>[]; rpcResult?: unknown; rpcError?: string } = {}) {
  const inserts: { table: string; row: Record<string, unknown> }[] = [];
  const selects: { table: string; query: string }[] = [];
  const rpcs: { name: string; body: Record<string, unknown> }[] = [];
  const rest: Rest = {
    async select(table, query) {
      selects.push({ table, query });
      return table === 'ledger_lines' ? (options.lines ?? []) : (options.rows ?? []);
    },
    async insert(table, row) { inserts.push({ table, row }); },
    async patch() { /* not used by the link tests */ },
    async rpc(name, body) {
      rpcs.push({ name, body });
      if (options.rpcError) throw new LinkError(options.rpcError as LinkError['code']);
      return options.rpcResult;
    },
  };
  return { rest, inserts, selects, rpcs };
}

const config = (extra: Partial<Parameters<typeof issueLink>[1]> = {}) => ({ secret: SECRET, now: () => NOW, ...extra });

describe('issuing a link', () => {
  it('stores only the keyed hash, and gives the token back once', async () => {
    const { rest, inserts } = fakeRest();
    const { token } = await issueLink(rest, config(), { caseId: CASE, advocateId: ADVOCATE });
    expect(inserts).toHaveLength(1);
    const row = inserts[0]!.row;
    expect(inserts[0]!.table).toBe('advocate_links');
    expect(row.token_hash).toBe(hashToken(token, SECRET));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row).toMatchObject({ case_id: CASE, advocate_id: ADVOCATE });
  });

  it('expires after the app setting, counted from now', async () => {
    const { rest, inserts } = fakeRest();
    const { expiresAt } = await issueLink(rest, config(), { caseId: CASE, advocateId: ADVOCATE });
    expect(expiresAt.getTime() - NOW.getTime()).toBe(APP_SETTINGS.magicLinkTtlHours * 3_600_000);
    expect(inserts[0]!.row.expires_at).toBe(expiresAt.toISOString());
  });

  it('uses the ttl it is given, instead of the setting', async () => {
    const { rest, inserts } = fakeRest();
    const { expiresAt } = await issueLink(rest, config({ ttlHours: 2 }), { caseId: CASE, advocateId: ADVOCATE });
    expect(expiresAt.getTime() - NOW.getTime()).toBe(2 * 3_600_000);
    expect(inserts).toHaveLength(1);
  });

  it('refuses to run with single use turned off: the database enforces it, and the app setting must agree', async () => {
    const { rest, inserts } = fakeRest();
    await expect(issueLink(rest, config({ singleUse: false }), { caseId: CASE, advocateId: ADVOCATE }))
      .rejects.toMatchObject({ code: 'single_use_required' });
    expect(inserts).toEqual([]);
  });

  it('never puts the token in an error', async () => {
    const { rest } = fakeRest();
    try {
      await issueLink(rest, { secret: 'short', now: () => NOW }, { caseId: CASE, advocateId: ADVOCATE });
      throw new Error('should have refused');
    } catch (error) {
      expect((error as Error).message).toBe('secret_too_short');
    }
  });
});

describe('the state of a link', () => {
  it('is open, used, revoked or expired, and revoked or used win over expiry', () => {
    const later = new Date(NOW.getTime() + 3_600_000);
    const earlier = new Date(NOW.getTime() - 3_600_000);
    expect(stateAt({ expiresAt: later, usedAt: null, revokedAt: null }, NOW)).toBe('open');
    expect(stateAt({ expiresAt: earlier, usedAt: null, revokedAt: null }, NOW)).toBe('expired');
    expect(stateAt({ expiresAt: later, usedAt: NOW, revokedAt: null }, NOW)).toBe('used');
    expect(stateAt({ expiresAt: earlier, usedAt: NOW, revokedAt: NOW }, NOW)).toBe('revoked');
    expect(stateAt({ expiresAt: earlier, usedAt: NOW, revokedAt: null }, NOW)).toBe('used');
  });

  it('is expired at exactly the expiry instant, and open one millisecond before', () => {
    const expiresAt = new Date('2026-12-13T08:00:00Z');
    expect(stateAt({ expiresAt, usedAt: null, revokedAt: null }, expiresAt)).toBe('expired');
    expect(stateAt({ expiresAt, usedAt: null, revokedAt: null }, new Date(expiresAt.getTime() - 1))).toBe('open');
  });

  it('switches to expired at exactly the expiry instant (property over any instant)', () => {
    const expiresAt = new Date('2026-12-13T08:00:00Z');
    fc.assert(fc.property(fc.integer({ min: -10 * 86_400_000, max: 10 * 86_400_000 }), (offset) => {
      const at = new Date(expiresAt.getTime() + offset);
      expect(stateAt({ expiresAt, usedAt: null, revokedAt: null }, at)).toBe(offset >= 0 ? 'expired' : 'open');
    }), { numRuns: 300 });
  });

  it('reads a link by the hash of its token, and writes nothing', async () => {
    const { rest, selects, inserts, rpcs } = fakeRest({
      rows: [{ id: L1, case_id: CASE, advocate_id: ADVOCATE, expires_at: '2026-12-13T08:00:00Z', used_at: null, revoked_at: null }],
    });
    const token = 'a'.repeat(43);
    const link = await readLink(rest, config(), token);
    expect(link).toMatchObject({ id: L1, caseId: CASE, state: 'open' });
    expect(selects[0]!.query).toContain(`token_hash=eq.${hashToken(token, SECRET)}`);
    expect(selects[0]!.query).not.toContain(token);
    expect(inserts).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it('returns null for a token of the wrong shape, without asking the database', async () => {
    const { rest, selects } = fakeRest();
    expect(await readLink(rest, config(), 'short')).toBeNull();
    expect(selects).toEqual([]);
  });
});

describe('sending an answer through a link', () => {
  const linkRow = { id: L1, case_id: CASE, advocate_id: ADVOCATE, expires_at: '2026-12-13T08:00:00Z', used_at: null, revoked_at: null };
  const openLines = [{ id: L1, amount_cents: 100_000 }, { id: L2, amount_cents: 250_000 }];
  const answer = {
    lines: [{ ledgerLineId: L1, position: 'admit' }, { ledgerLineId: L2, position: 'dispute', reason: 'never_received' }],
  };

  it('checks the answer, then calls the database once with the hash and the lines', async () => {
    const { rest, rpcs } = fakeRest({ rows: [linkRow], lines: openLines, rpcResult: { response_id: 'r1', late: false, replayed: false } });
    const submissionId = '77777777-7777-4777-8777-777777777777';
    const result = await submitAnswer(rest, config(), { token: 'a'.repeat(43), submissionId, answer });
    expect(result).toEqual({ responseId: 'r1', late: false, replayed: false });
    expect(rpcs).toHaveLength(1);
    expect(rpcs[0]!.name).toBe('submit_advocate_response');
    expect(rpcs[0]!.body).toMatchObject({ p_token_hash: hashToken('a'.repeat(43), SECRET), p_submission_id: submissionId });
    expect(JSON.stringify(rpcs[0]!.body)).not.toContain('a'.repeat(43));
  });

  it('refuses a bad answer before any database write', async () => {
    const { rest, rpcs } = fakeRest({ rows: [linkRow], lines: openLines });
    await expect(submitAnswer(rest, config(), { token: 'a'.repeat(43), submissionId: L2, answer: { lines: [{ ledgerLineId: L1, position: 'admit' }] } }))
      .rejects.toMatchObject({ code: 'lines_mismatch' });
    expect(rpcs).toEqual([]);
  });

  it('sends a repeat of the same submission to the database, which answers it again (replayed)', async () => {
    const { rest, rpcs } = fakeRest({ rows: [{ ...linkRow, used_at: NOW.toISOString(), response_id: 'r1' }], lines: [], rpcResult: { response_id: 'r1', late: false, replayed: true } });
    const result = await submitAnswer(rest, config(), { token: 'a'.repeat(43), submissionId: L2, answer });
    expect(result.replayed).toBe(true);
    expect(rpcs).toHaveLength(1);
  });

  it('passes the database refusal through as its code', async () => {
    const { rest } = fakeRest({ rows: [linkRow], lines: openLines, rpcError: 'link_expired' });
    await expect(submitAnswer(rest, config(), { token: 'a'.repeat(43), submissionId: L2, answer }))
      .rejects.toMatchObject({ code: 'link_expired', message: 'link_expired' });
  });

  it('refuses a token it does not know, and a malformed one, before reading any lines', async () => {
    const unknown = fakeRest({ rows: [] });
    await expect(submitAnswer(unknown.rest, config(), { token: 'a'.repeat(43), submissionId: L2, answer })).rejects.toMatchObject({ code: 'link_unknown' });
    expect(unknown.selects.map((s) => s.table)).toEqual(['advocate_links']);
    const malformed = fakeRest();
    await expect(submitAnswer(malformed.rest, config(), { token: 'short', submissionId: L2, answer })).rejects.toMatchObject({ code: 'link_unknown' });
    expect(malformed.selects).toEqual([]);
  });
});
