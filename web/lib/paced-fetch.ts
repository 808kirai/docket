// A fetch that keeps its calls a set time apart, counts them, and reports the first HTTP 429 (what the quota says, never
// the body's text). For the eval on a free-tier key, where a burst of calls spends the day's allowance. Off unless the
// eval bridge asks for it (LLM_MIN_INTERVAL_MS).
import type { FetchLike } from './llm-providers';

/** Which quota a 429 names and what it allows, from the error body: ids, limits and the wait, never a message. */
export function describeRateLimit(body: unknown): string {
  const error = (body as { error?: { status?: unknown; details?: unknown } } | null)?.error;
  const parts: string[] = [];
  if (typeof error?.status === 'string') parts.push(error.status);
  for (const detail of Array.isArray(error?.details) ? (error.details as Record<string, unknown>[]) : []) {
    for (const violation of Array.isArray(detail?.violations) ? (detail.violations as Record<string, unknown>[]) : []) {
      if (typeof violation.quotaId === 'string') {
        parts.push(`quota ${violation.quotaId}${typeof violation.quotaValue === 'string' ? ` limit ${violation.quotaValue}` : ''}`);
      }
    }
    if (typeof detail?.retryDelay === 'string') parts.push(`retry after ${detail.retryDelay}`);
  }
  return parts.length > 0 ? parts.join('; ') : 'no details';
}

export interface PacedFetchOptions {
  fetchImpl: FetchLike;
  /** The least time between the start of one call and the start of the next. */
  minIntervalMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Called once, with the description, for the first 429, before its answer is returned. */
  onRateLimit?: (description: string) => void;
}

export type PacedFetch = FetchLike & { requests(): number };

export function pacedFetch({ fetchImpl, minIntervalMs, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onRateLimit }: PacedFetchOptions): PacedFetch {
  let lastStart: number | null = null;
  let count = 0;
  let reported = false;
  const paced = (async (input, init) => {
    if (lastStart !== null) {
      const wait = lastStart + minIntervalMs - now();
      if (wait > 0) await sleep(wait);
    }
    lastStart = now();
    count += 1;
    const response = await fetchImpl(input, init);
    if (response.status === 429 && !reported) {
      reported = true;
      const body = await response.clone().json().catch(() => null);
      onRateLimit?.(describeRateLimit(body));
    }
    return response;
  }) as PacedFetch;
  paced.requests = () => count;
  return paced;
}
