// The call for an answer's refusals (migration 0026) pass through a remote call as codes, so the route form can say
// why nothing was changed. Any other refusal text still becomes db_failed.
import { describe, expect, it } from 'vitest';
import { createRest, createRestAs, DatabaseRefusal } from './rest';
import { LinkError } from './errors';

const URL_BASE = 'https://db.example.test';

function refusing(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 400, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
}

async function rpcError(body: unknown, asOfficer = false): Promise<unknown> {
  const rest = asOfficer
    ? createRestAs({ url: URL_BASE, anonKey: 'anon-key-for-tests', accessToken: 'token-for-tests', fetch: refusing(body) })
    : createRest({ url: URL_BASE, serviceKey: 'service-key-for-tests', fetch: refusing(body) });
  try {
    await rest.rpc('call_for_answer', { p_case_id: 'x', p_reason: '', p_rules_version: 'v', p_working_days: 10 });
  } catch (error) {
    return error;
  }
  throw new Error('expected a refusal');
}

describe('a call for an answer passes its own refusals through as codes', () => {
  for (const code of ['answer_deadline_open', 'working_days_invalid']) {
    it(`${code} comes back as a DatabaseRefusal with that code, as the officer or the server`, async () => {
      for (const asOfficer of [true, false]) {
        const caught = await rpcError({ message: code, code: code === 'working_days_invalid' ? '22023' : 'P0001' }, asOfficer);
        expect(caught).toBeInstanceOf(DatabaseRefusal);
        expect((caught as DatabaseRefusal).code).toBe(code);
      }
    });
  }

  it('a refusal with more text than the code is still db_failed', async () => {
    const caught = await rpcError({ message: 'answer_deadline_open for PII-name', code: 'P0001' }, true);
    expect(caught).toBeInstanceOf(LinkError);
    expect((caught as LinkError).code).toBe('db_failed');
  });
});
