// The log-safe cause of a failure, and the codes each layer hands up to it. No message, value or key gets through.
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { LinkError } from './advocate-link/errors';
import { createRest, DatabaseRefusal, DuplicateRowError } from './advocate-link/rest';
import { failureCause } from './failure-cause';
import { callLlm } from './llm';
import { LlmProviderError, type LlmProvider } from './llm-providers';
import { suggestForCase, type SkipReason } from './mandate/case-suggest';
import { TimerError } from './timers/types';

describe('failureCause', () => {
  it.each([
    [new LinkError('secret_missing'), 'link secret_missing'],
    [new LinkError('db_failed', 'http 404, db PGRST202'), 'link db_failed (http 404, db PGRST202)'],
    [new TimerError('not_configured'), 'timer not_configured'],
    [new DatabaseRefusal('actor_not_allowed'), 'refused actor_not_allowed'],
    [new DuplicateRowError(), 'duplicate row'],
    [new TypeError('a name and a number'), 'unexpected TypeError'],
    ['a thrown string', 'unknown'],
  ])('%s', (error, cause) => {
    expect(failureCause(error)).toBe(cause);
  });
});

describe('the REST client hands up the status and the database code, never its text', () => {
  async function caught(fetchFn: typeof fetch): Promise<unknown> {
    const rest = createRest({ url: 'https://db.example.test', serviceKey: 'k', fetch: fetchFn });
    try {
      await rest.insert('ai_suggestions', {});
    } catch (error) {
      return error;
    }
    throw new Error('expected a failure');
  }
  const refusing = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it.each([
    [403, { code: '42501', message: 'permission denied for table of Wakili Sampuli' }, 'http 403, db 42501'],
    [400, { code: '21000', message: 'UPDATE requires a WHERE clause' }, 'http 400, db 21000'],
    [404, { code: 'PGRST202', message: 'Could not find the function' }, 'http 404, db PGRST202'],
    [500, { code: 'Wakili Sampuli', message: 'text' }, 'http 500'],
  ])('status %i', async (status, body, detail) => {
    const error = (await caught(refusing(status, body))) as LinkError;
    expect(error.detail).toBe(detail);
    expect(failureCause(error)).toBe(`link db_failed (${detail})`);
    expect(JSON.stringify(error)).not.toContain('Sampuli');
  });

  it('a request that never arrives is "network"', async () => {
    const error = await caught((async () => { throw new Error('https://db.example.test unreachable'); }) as unknown as typeof fetch);
    expect(failureCause(error)).toBe('link db_failed (network)');
  });
});

describe('callLlm hands up the provider code and status', () => {
  const call = {
    instructions: 'Answer with the object.',
    documents: [{ label: 'complaint', text: 'a short note' }],
    schema: z.object({ a: z.string() }),
    scope: 'test',
    promptVersion: 'v1',
  };
  const failing = (error: LlmProviderError): LlmProvider => ({ name: 'fake', model: 'fake-1', generate: async () => { throw error; } });

  it('an error status', async () => {
    const result = await callLlm(call, { provider: failing(new LlmProviderError('http_error', 429)), cache: null });
    expect(result).toMatchObject({ ok: false, why: 'provider_error', detail: 'http_error 429' });
  });

  it('no answer at all', async () => {
    const result = await callLlm(call, { provider: failing(new LlmProviderError('network')), cache: null });
    expect(result).toMatchObject({ ok: false, why: 'provider_error', detail: 'network' });
  });
});

describe('suggestForCase says why it has nothing to suggest on', () => {
  const CASE_ID = '22222222-2222-4222-8222-222222222222';

  async function reasonFor(rows: Record<string, Record<string, unknown>[]>, caseId = CASE_ID): Promise<SkipReason[]> {
    const reasons: SkipReason[] = [];
    const rest = { select: async (table: string) => rows[table] ?? [] } as unknown as Parameters<typeof suggestForCase>[0]['officer'];
    const result = await suggestForCase({ caseId, officer: rest, service: rest, corpus: [], onSkip: (reason) => reasons.push(reason) });
    expect(result).toBeNull();
    return reasons;
  }

  it.each([
    ['bad_case_id', {}, 'not-an-id'],
    ['case_not_readable', {}, CASE_ID],
    ['no_respondent_type', { cases: [{ respondent_type: null }] }, CASE_ID],
    ['no_complaint_text', { cases: [{ respondent_type: 'advocate' }] }, CASE_ID],
  ] as const)('%s', async (reason, rows, caseId) => {
    expect(await reasonFor(rows as unknown as Record<string, Record<string, unknown>[]>, caseId)).toEqual([reason]);
  });
});
