// The demo clock's refusals pass through a remote call as codes; any other remote refusal still becomes db_failed.
import { describe, expect, it } from 'vitest';
import { createRest, DatabaseRefusal } from './rest';
import { LinkError } from './errors';

const URL_BASE = 'https://db.example.test';
const KEY = 'service-key-for-tests';

function refusing(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 400, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
}

async function rpcError(body: unknown): Promise<unknown> {
  const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: refusing(body) });
  try {
    await rest.rpc('skip_demo_clock', { p_days: 3 });
  } catch (error) {
    return error;
  }
  throw new Error('expected a refusal');
}

describe('a remote call passes the demo clock refusals through as codes', () => {
  it('demo_clock_disabled comes back as a DatabaseRefusal with that code', async () => {
    const caught = await rpcError({ message: 'demo_clock_disabled', code: '55000' });
    expect(caught).toBeInstanceOf(DatabaseRefusal);
    expect((caught as DatabaseRefusal).code).toBe('demo_clock_disabled');
  });

  it('actor_not_allowed comes back as a DatabaseRefusal with that code', async () => {
    const caught = await rpcError({ message: 'actor_not_allowed', code: '42501' });
    expect(caught).toBeInstanceOf(DatabaseRefusal);
    expect((caught as DatabaseRefusal).code).toBe('actor_not_allowed');
  });

  it('any other short code from a remote call is still db_failed', async () => {
    const caught = await rpcError({ message: 'some_other_refusal', code: 'P0001' });
    expect(caught).toBeInstanceOf(LinkError);
    expect((caught as LinkError).code).toBe('db_failed');
  });

  it('a database text is never passed through, even when it names a clock code with words around it', async () => {
    const caught = await rpcError({ message: 'demo_clock_disabled for Wakili Sampuli', code: '55000' });
    expect(caught).toBeInstanceOf(LinkError);
    expect(JSON.stringify(caught)).not.toContain('Sampuli');
  });
});
