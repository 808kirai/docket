import { describe, expect, it } from 'vitest';
import { docsvcOptionsFromEnv, parseStatement, type StatementKind } from './client';

const PASSWORD = 'statement-password-for-tests';
const FILE = new Uint8Array([37, 80, 68, 70, 45]);

function okStatement() {
  return {
    rows: [{
      row_no: 1, receipt_no: 'RC1', occurred_on: '2026-12-02', completed_at: null, details: 'Transfer', status: 'Completed',
      paid_in_cents: 4500000, withdrawn_cents: 0, balance_cents: 4500000, counterparty: null,
    }],
    skipped_rows: [],
    order: 'oldest_first',
    reconciled: true,
    first_mismatch_row_no: null,
    broken_row_nos: [],
    checked_links: 1,
    totals_match: true,
  };
}

function fakeFetch(reply: Response | Error) {
  const seen: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} });
    if (reply instanceof Error) throw reply;
    return reply;
  }) as typeof fetch;
  return { fetch: fetchFn, seen };
}

const options = (fetchFn: typeof fetch) => ({ url: 'https://docsvc.example.test/', secret: 'shared-secret-for-tests', fetch: fetchFn });

describe('calling the parser', () => {
  it('posts the file to the parser for that kind, with the shared secret in a header', async () => {
    for (const kind of ['mpesa', 'bank'] as StatementKind[]) {
      const { fetch, seen } = fakeFetch(new Response(JSON.stringify(okStatement()), { status: 200 }));
      const outcome = await parseStatement(options(fetch), kind, FILE, null);
      expect(outcome.ok).toBe(true);
      expect(seen[0].url).toBe(`https://docsvc.example.test/parse/${kind}`);
      expect(seen[0].init.method).toBe('POST');
      expect((seen[0].init.headers as Record<string, string>)['x-docsvc-secret']).toBe('shared-secret-for-tests');
    }
  });

  it('sends the password in the form body only when one is given', async () => {
    const { fetch, seen } = fakeFetch(new Response(JSON.stringify(okStatement()), { status: 200 }));
    await parseStatement(options(fetch), 'mpesa', FILE, PASSWORD);
    const form = seen[0].init.body as FormData;
    expect(form.get('password')).toBe(PASSWORD);
    expect(form.get('file')).toBeInstanceOf(Blob);
  });

  it('the parser result is passed on as the fields the upload shows', async () => {
    const { fetch } = fakeFetch(new Response(JSON.stringify(okStatement()), { status: 200 }));
    const outcome = await parseStatement(options(fetch), 'bank', FILE, null);
    expect(outcome).toEqual({ ok: true, statement: expect.objectContaining({ reconciled: true, checked_links: 1, totals_match: true }) });
  });

  it('with no URL or no secret, the outcome is docsvc_not_available and nothing is sent', async () => {
    const { fetch, seen } = fakeFetch(new Response('{}', { status: 200 }));
    expect(await parseStatement({ url: '', secret: 's', fetch }, 'mpesa', FILE, null)).toEqual({ ok: false, code: 'docsvc_not_available' });
    expect(await parseStatement({ url: 'https://d.example.test', secret: undefined, fetch }, 'mpesa', FILE, null)).toEqual({ ok: false, code: 'docsvc_not_available' });
    expect(seen).toHaveLength(0);
  });

  it('a network failure is docsvc_not_available, and the error text is not kept', async () => {
    const { fetch } = fakeFetch(new Error(`connect failed for ${PASSWORD}`));
    const outcome = await parseStatement(options(fetch), 'mpesa', FILE, PASSWORD);
    expect(outcome).toEqual({ ok: false, code: 'docsvc_not_available' });
    expect(JSON.stringify(outcome)).not.toContain(PASSWORD);
  });

  it('the parser codes pass through, and any other code is docsvc_failed', async () => {
    const wrong = fakeFetch(new Response(JSON.stringify({ error: { code: 'wrong_password' } }), { status: 422 }));
    expect(await parseStatement(options(wrong.fetch), 'mpesa', FILE, PASSWORD)).toEqual({ ok: false, code: 'wrong_password' });
    const odd = fakeFetch(new Response(JSON.stringify({ error: { code: 'something new from elsewhere' } }), { status: 500 }));
    expect(await parseStatement(options(odd.fetch), 'mpesa', FILE, null)).toEqual({ ok: false, code: 'docsvc_failed' });
    const plain = fakeFetch(new Response('Internal error with the file name', { status: 500 }));
    expect(await parseStatement(options(plain.fetch), 'mpesa', FILE, null)).toEqual({ ok: false, code: 'docsvc_failed' });
  });

  it('a reply that is not a parse result is docsvc_failed', async () => {
    const { fetch } = fakeFetch(new Response(JSON.stringify({ rows: 'nope' }), { status: 200 }));
    expect(await parseStatement(options(fetch), 'bank', FILE, null)).toEqual({ ok: false, code: 'docsvc_failed' });
  });
});

describe('the password and the timeout', () => {
  it('sends no password field when there is none, and none for an empty string either', async () => {
    for (const password of [null, '']) {
      const { fetch, seen } = fakeFetch(new Response(JSON.stringify(okStatement()), { status: 200 }));
      await parseStatement(options(fetch), 'mpesa', FILE, password);
      expect((seen[0].init.body as FormData).has('password')).toBe(false);
    }
  });

  it('every request carries an abort signal, so a parser that never answers cannot hold the upload', async () => {
    const { fetch, seen } = fakeFetch(new Response(JSON.stringify(okStatement()), { status: 200 }));
    await parseStatement(options(fetch), 'bank', FILE, null);
    expect(seen[0].init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('the environment', () => {
  it('reads the URL and the secret from DOCSVC_URL and DOCSVC_SHARED_SECRET', () => {
    expect(docsvcOptionsFromEnv({ DOCSVC_URL: 'https://d.example.test', DOCSVC_SHARED_SECRET: 's' })).toEqual({ url: 'https://d.example.test', secret: 's' });
    expect(docsvcOptionsFromEnv({})).toEqual({ url: undefined, secret: undefined });
  });
});
