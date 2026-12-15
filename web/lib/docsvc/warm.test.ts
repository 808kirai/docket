import { describe, it, expect, vi } from 'vitest';
import { healthUrlOf, warmDocsvc } from './warm';
import { APP_SETTINGS } from '../config/app-settings';

describe('docsvc warm-up', () => {
  it('builds the /health address from DOCSVC_URL, with or without a trailing slash', () => {
    expect(healthUrlOf('https://docsvc.example.test')).toBe('https://docsvc.example.test/health');
    expect(healthUrlOf('https://docsvc.example.test//')).toBe('https://docsvc.example.test/health');
    expect(healthUrlOf(undefined)).toBeNull();
    expect(healthUrlOf('  ')).toBeNull();
  });

  it('sends one GET to /health with a short timeout signal, and logs nothing on success', async () => {
    const fetch = vi.fn(async () => new Response('{"status":"ok"}', { status: 200 }));
    const log = vi.fn();
    await warmDocsvc({ url: 'https://docsvc.example.test/', fetch, log });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://docsvc.example.test/health');
    expect(init.method).toBe('GET');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(log).not.toHaveBeenCalled();
  });

  it('the timeout is a short app setting', () => {
    expect(APP_SETTINGS.docsvcWarmTimeoutSeconds).toBeGreaterThan(0);
    expect(APP_SETTINGS.docsvcWarmTimeoutSeconds).toBeLessThanOrEqual(10);
  });

  it('asks for a timeout of docsvcWarmTimeoutSeconds, and a timeout is logged as a code', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      const fetch = vi.fn(async () => {
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      });
      const log = vi.fn();
      await expect(warmDocsvc({ url: 'https://docsvc.example.test', fetch, log })).resolves.toBeUndefined();
      expect(timeout).toHaveBeenCalledWith(APP_SETTINGS.docsvcWarmTimeoutSeconds * 1000);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).toBe('docsvc warm-up: no answer (TimeoutError)');
    } finally {
      timeout.mockRestore();
    }
  });

  it('skips without a call when DOCSVC_URL is not set', async () => {
    const fetch = vi.fn();
    const log = vi.fn();
    await warmDocsvc({ url: undefined, fetch, log });
    await warmDocsvc({ url: '', fetch, log });
    expect(fetch).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('never throws or rejects, and logs one codes-only line without the URL', async () => {
    const secretish = 'https://docsvc.example.test/private-path';
    const cases: Array<typeof fetch> = [
      vi.fn(async () => { throw new TypeError(`fetch failed for ${secretish}`); }),
      vi.fn(() => { throw new Error('sync boom'); }) as unknown as typeof fetch,
      vi.fn(async () => new Response('upstream text', { status: 503 })),
    ];
    for (const fetch of cases) {
      const log = vi.fn();
      await expect(warmDocsvc({ url: secretish, fetch, log })).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledTimes(1);
      const line = String(log.mock.calls[0][0]);
      expect(line).toMatch(/^docsvc warm-up: (status \d{3}|no answer \([A-Za-z]+\))$/);
      expect(line).not.toContain('example.test');
    }
  });

  it('a log function that throws does not break the caller', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 500 }));
    const log = vi.fn(() => { throw new Error('log broke'); });
    await expect(warmDocsvc({ url: 'https://docsvc.example.test', fetch, log })).resolves.toBeUndefined();
  });
});
