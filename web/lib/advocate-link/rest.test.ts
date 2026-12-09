import { describe, expect, it } from 'vitest';
import { LinkError } from './errors';
import { createRest, createRestAs, DuplicateRowError } from './rest';

const KEY = 'service-key-do-not-leak-0123456789';
const URL_BASE = 'https://db.example.test';

function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return respond(url, init);
  }) as typeof fetch;
  return { fn, calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('the REST client', () => {
  it('sends the key in the headers, and never in the URL', async () => {
    const { fn, calls } = fakeFetch(() => json([]));
    const rest = createRest({ url: `${URL_BASE}/`, serviceKey: KEY, fetch: fn });
    await rest.select('advocate_links', 'select=id&token_hash=eq.abc');
    const [call] = calls;
    expect(call!.url).toBe(`${URL_BASE}/rest/v1/advocate_links?select=id&token_hash=eq.abc`);
    expect(call!.url).not.toContain(KEY);
    expect((call!.init.headers as Record<string, string>).apikey).toBe(KEY);
  });

  it('inserts with return=minimal and returns nothing', async () => {
    const { fn, calls } = fakeFetch(() => new Response(null, { status: 201 }));
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fn });
    await expect(rest.insert('advocate_links', { token_hash: 'h' })).resolves.toBeUndefined();
    expect((calls[0]!.init.headers as Record<string, string>).Prefer).toBe('return=minimal');
  });

  it('passes a known database code through, and nothing else', async () => {
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fakeFetch(() => json({ message: 'link_used', code: 'P0001' }, 400)).fn });
    await expect(rest.rpc('submit_advocate_response', {})).rejects.toMatchObject({ code: 'link_used' });
  });

  it('turns any other database message into db_failed, so a database text never leaves', async () => {
    const leaky = 'duplicate key: advocate Wakili Sampuli DEMO/0001 at https://db.example.test';
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fakeFetch(() => json({ message: leaky }, 500)).fn });
    let caught: unknown;
    try { await rest.rpc('x', {}); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(LinkError);
    expect((caught as LinkError).code).toBe('db_failed');
    expect((caught as Error).message).toBe('db_failed');
    expect(JSON.stringify(caught)).not.toContain('Sampuli');
  });

  it('raises DuplicateRowError for a unique violation (23505), without the database text', async () => {
    const text = 'duplicate key value violates unique constraint money_movements_one_statement_row, Key (case_id, source_ref)=(x)';
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fakeFetch(() => json({ code: '23505', message: text }, 409)).fn });
    let caught: unknown;
    try { await rest.insertMany!('money_movements', [{ case_id: 'x' }]); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(DuplicateRowError);
    expect((caught as Error).message).toBe('duplicate');
    expect(JSON.stringify(caught)).not.toContain('money_movements');
  });

  it('treats a network failure as db_failed, and does not print the cause', async () => {
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: (async () => { throw new Error(`refused ${KEY}`); }) as typeof fetch });
    await expect(rest.select('x', 'select=id')).rejects.toMatchObject({ code: 'db_failed', message: 'db_failed' });
  });

  it('refuses to start with no key, with a code only', () => {
    expect(() => createRest({ url: URL_BASE, serviceKey: '' })).toThrow(new LinkError('secret_missing'));
  });

  it('returns no rows when the response is not a list', async () => {
    const rest = createRest({ url: URL_BASE, serviceKey: KEY, fetch: fakeFetch(() => json({ unexpected: true })).fn });
    expect(await rest.select('x', 'select=id')).toEqual([]);
  });
});

describe('the REST client as a signed-in user', () => {
  it('sends the public key and the user\'s token, never the service key', async () => {
    const { fn, calls } = fakeFetch(() => json([{ role: 'officer' }]));
    const rest = createRestAs({ url: `${URL_BASE}/`, anonKey: 'anon-public', accessToken: 'user-token', fetch: fn });
    expect(await rest.select('users', 'select=role')).toEqual([{ role: 'officer' }]);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.apikey).toBe('anon-public');
    expect(headers.Authorization).toBe('Bearer user-token');
    expect(JSON.stringify(calls[0]!.init)).not.toContain(KEY);
  });

  it('refuses to start without a token or a public key', () => {
    expect(() => createRestAs({ url: URL_BASE, anonKey: '', accessToken: 't' })).toThrow(new LinkError('secret_missing'));
    expect(() => createRestAs({ url: URL_BASE, anonKey: 'a', accessToken: '' })).toThrow(new LinkError('secret_missing'));
  });
});
