import { describe, expect, it } from 'vitest';
import { APP_SETTINGS } from '../config/app-settings';
import { ensureBucket, putStatement, removeStatement, signedStatementUrl, statementPath, StorageError } from './statements';

const CASE = '11111111-2222-3333-4444-555555555555';
const SHA = 'a'.repeat(64);
const KEY = 'service-key-for-tests';

type Seen = { url: string; method: string; headers: Record<string, string>; body: unknown };

function fakeFetch(replies: Array<Response | Error>): { fetch: typeof fetch; seen: Seen[] } {
  const seen: Seen[] = [];
  const queue = [...replies];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({
      url: String(url),
      method: String(init?.method),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body,
    });
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next ?? new Response('{}', { status: 200 });
  }) as typeof fetch;
  return { fetch: fetchFn, seen };
}

const options = (fetchFn: typeof fetch) => ({ url: 'https://proj.example.test/', serviceKey: KEY, fetch: fetchFn });

describe('statement paths', () => {
  it('are <case>/<sha-256>.pdf, and refuse anything else', () => {
    expect(statementPath(CASE, SHA)).toBe(`${CASE}/${SHA}.pdf`);
    expect(() => statementPath('not-a-uuid', SHA)).toThrow(RangeError);
    expect(() => statementPath(CASE, 'A'.repeat(64))).toThrow(RangeError);
    expect(() => statementPath(CASE, '../../etc')).toThrow(RangeError);
  });
});

describe('the statements bucket', () => {
  it('is left alone when it exists', async () => {
    const { fetch, seen } = fakeFetch([new Response('{}', { status: 200 })]);
    await ensureBucket(options(fetch));
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe('GET');
    expect(seen[0].url).toBe('https://proj.example.test/storage/v1/bucket/statements');
  });

  it('is made private when it does not exist', async () => {
    const { fetch, seen } = fakeFetch([new Response('{}', { status: 404 }), new Response('{}', { status: 200 })]);
    await ensureBucket(options(fetch));
    expect(seen[1].method).toBe('POST');
    expect(JSON.parse(String(seen[1].body))).toEqual({ id: 'statements', name: 'statements', public: false });
  });

  it('a bucket that cannot be checked or made is storage_failed', async () => {
    const { fetch } = fakeFetch([new Response('{}', { status: 500 })]);
    await expect(ensureBucket(options(fetch))).rejects.toMatchObject({ code: 'storage_failed' });
  });
});

describe('storing a statement', () => {
  it('uploads the bytes as they are, and says it created the object', async () => {
    const bytes = new Uint8Array([37, 80, 68, 70]);
    const { fetch, seen } = fakeFetch([new Response('{}', { status: 200 })]);
    expect(await putStatement(options(fetch), `${CASE}/${SHA}.pdf`, bytes)).toBe('created');
    expect(seen[0].url).toBe(`https://proj.example.test/storage/v1/object/statements/${CASE}/${SHA}.pdf`);
    expect(seen[0].headers['x-upsert']).toBe('false');
    expect(seen[0].body).toBe(bytes);
  });

  it('an object that is already there is reported as existing, not created', async () => {
    const { fetch } = fakeFetch([new Response('{}', { status: 409 })]);
    expect(await putStatement(options(fetch), `${CASE}/${SHA}.pdf`, new Uint8Array([1]))).toBe('exists');
  });

  it('a network failure or a refusal is storage_failed, with no service text', async () => {
    const network = fakeFetch([new Error('connect ECONNREFUSED secret')]);
    await expect(putStatement(options(network.fetch), `${CASE}/${SHA}.pdf`, new Uint8Array([1]))).rejects.toBeInstanceOf(StorageError);
    const refused = fakeFetch([new Response('{"message":"secret text"}', { status: 400 })]);
    const error = await putStatement(options(refused.fetch), `${CASE}/${SHA}.pdf`, new Uint8Array([1])).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'storage_failed' });
    expect(String(error)).not.toContain('secret');
  });

  it('removal names the one object', async () => {
    const { fetch, seen } = fakeFetch([new Response('{}', { status: 200 })]);
    await removeStatement(options(fetch), `${CASE}/${SHA}.pdf`);
    expect(seen[0].method).toBe('DELETE');
    expect(JSON.parse(String(seen[0].body))).toEqual({ prefixes: [`${CASE}/${SHA}.pdf`] });
  });
});

describe('removing a statement that did not save', () => {
  it('a refused removal is storage_failed, with no storage text', async () => {
    const { fetch } = fakeFetch([new Response('{"message":"storage text"}', { status: 500 })]);
    const error = await removeStatement(options(fetch), `${CASE}/${SHA}.pdf`).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'storage_failed' });
    expect(String(error)).not.toContain('storage text');
  });
});

describe('viewing a statement', () => {
  it('asks for a signed link that lasts the app setting, and returns it in full', async () => {
    const { fetch, seen } = fakeFetch([new Response(JSON.stringify({ signedURL: '/object/sign/statements/x.pdf?token=t' }), { status: 200 })]);
    const url = await signedStatementUrl(options(fetch), `${CASE}/${SHA}.pdf`);
    expect(JSON.parse(String(seen[0].body))).toEqual({ expiresIn: APP_SETTINGS.statementLinkSeconds });
    expect(url).toBe('https://proj.example.test/storage/v1/object/sign/statements/x.pdf?token=t');
  });

  it('a reply without a signed link is storage_failed', async () => {
    const { fetch } = fakeFetch([new Response('{"signedURL":"https://elsewhere.example/x"}', { status: 200 })]);
    await expect(signedStatementUrl(options(fetch), `${CASE}/${SHA}.pdf`)).rejects.toMatchObject({ code: 'storage_failed' });
  });
});
