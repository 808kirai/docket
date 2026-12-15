// A cheap wake-up call to the document parser (docsvc). Render's free plan puts the service to sleep when it is quiet,
// so the first upload after a pause is slow. When an officer opens a case, the page sends one GET to /health and does
// not wait for it: the service starts waking before the officer uploads. Server-only. The result is ignored. Nothing is
// logged on success; a failure logs one line with a code only (never the URL or a body).
import { APP_SETTINGS } from '../config/app-settings';

export interface WarmOptions {
  url: string | undefined; // DOCSVC_URL
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

/** The /health address for a DOCSVC_URL, or null when the URL is not set. */
export function healthUrlOf(url: string | undefined): string | null {
  const base = url?.trim();
  if (!base) return null;
  return `${base.replace(/\/+$/, '')}/health`;
}

/**
 * Starts the wake-up call and returns a promise that always resolves (never rejects), so a caller can hand it to
 * Next's after() without awaiting it on the page's critical path. Does nothing when DOCSVC_URL is not set.
 */
export function warmDocsvc(options: WarmOptions = { url: process.env.DOCSVC_URL }): Promise<void> {
  const target = healthUrlOf(options.url);
  if (!target) return Promise.resolve();
  const write = options.log ?? ((line: string) => console.warn(line));
  const log = (line: string) => {
    try {
      write(line);
    } catch {
      // A failed log line must not break the page.
    }
  };
  try {
    const fetchFn = options.fetch ?? fetch;
    return fetchFn(target, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(APP_SETTINGS.docsvcWarmTimeoutSeconds * 1000),
    }).then(
      async (response) => {
        // Free the connection; the body is never read.
        await response.body?.cancel().catch(() => undefined);
        if (!response.ok) log(`docsvc warm-up: status ${response.status}`);
      },
      (error: unknown) => log(`docsvc warm-up: no answer (${codeOf(error)})`),
    ).catch(() => undefined);
  } catch (error) {
    log(`docsvc warm-up: no answer (${codeOf(error)})`);
    return Promise.resolve();
  }
}

/** A short code for a failed call: the error's name only (TimeoutError, TypeError...), never its message. */
function codeOf(error: unknown): string {
  return error instanceof Error && /^[A-Za-z]+$/.test(error.name) ? error.name : 'unknown';
}
