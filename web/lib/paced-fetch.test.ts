// The paced fetch: calls kept apart, counted, and the first 429 reported by its quota fields only.
import { describe, expect, it, vi } from 'vitest';
import { describeRateLimit, pacedFetch } from './paced-fetch';

/** A fake clock: sleeping moves it on. */
function clock() {
  let time = 1_000;
  const waits: number[] = [];
  return { now: () => time, sleep: async (ms: number) => { waits.push(ms); time += ms; }, advance: (ms: number) => { time += ms; }, waits };
}

const ok = () => new Response('{}', { status: 200 });
const limited = () => new Response(JSON.stringify({
  error: {
    status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your quota for project 1234567890 and model secret-model',
    details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '20' }] }, { retryDelay: '77742s' }],
  },
}), { status: 429 });

describe('pacedFetch', () => {
  it('does not wait for the first call, and keeps the next ones the interval apart', async () => {
    const c = clock();
    const fetchImpl = vi.fn(async () => ok());
    const paced = pacedFetch({ fetchImpl, minIntervalMs: 5_000, now: c.now, sleep: c.sleep });
    await paced('https://example.test/a', {});
    await paced('https://example.test/b', {});
    await paced('https://example.test/c', {});
    expect(c.waits).toEqual([5_000, 5_000]);
    expect(paced.requests()).toBe(3);
  });

  it('counts the interval from the start of the last call, so a slow call is not waited for twice', async () => {
    const c = clock();
    const paced = pacedFetch({ fetchImpl: async () => { c.advance(3_000); return ok(); }, minIntervalMs: 5_000, now: c.now, sleep: c.sleep });
    await paced('https://example.test/a', {});
    await paced('https://example.test/b', {});
    expect(c.waits).toEqual([2_000]);
  });

  it('does not wait when the interval has already passed', async () => {
    const c = clock();
    const paced = pacedFetch({ fetchImpl: async () => ok(), minIntervalMs: 5_000, now: c.now, sleep: c.sleep });
    await paced('https://example.test/a', {});
    c.advance(9_000);
    await paced('https://example.test/b', {});
    expect(c.waits).toEqual([]);
  });

  it('passes the answer through unchanged', async () => {
    const paced = pacedFetch({ fetchImpl: async () => new Response('{"a":1}', { status: 200 }), minIntervalMs: 0, now: () => 0, sleep: async () => {} });
    expect(await (await paced('https://example.test/a', {})).json()).toEqual({ a: 1 });
  });

  it('reports the first 429 once, by its quota fields, and still returns the answer', async () => {
    const reports: string[] = [];
    const paced = pacedFetch({ fetchImpl: async () => limited(), minIntervalMs: 0, now: () => 0, sleep: async () => {}, onRateLimit: (d) => reports.push(d) });
    const first = await paced('https://example.test/a', {});
    await paced('https://example.test/b', {});
    expect(first.status).toBe(429);
    expect(await first.json()).toMatchObject({ error: { status: 'RESOURCE_EXHAUSTED' } });
    expect(reports).toEqual(['RESOURCE_EXHAUSTED; quota GenerateRequestsPerDayPerProjectPerModel-FreeTier limit 20; retry after 77742s']);
  });

  it('is silent for an answer that is not a 429', async () => {
    const reports: string[] = [];
    await pacedFetch({ fetchImpl: async () => new Response('x', { status: 500 }), minIntervalMs: 0, now: () => 0, sleep: async () => {}, onRateLimit: (d) => reports.push(d) })('https://example.test/a', {});
    expect(reports).toEqual([]);
  });
});

describe('describeRateLimit', () => {
  it('never includes the error message, a project number or a model name', () => {
    const text = describeRateLimit(JSON.parse(JSON.stringify({
      error: { status: 'RESOURCE_EXHAUSTED', message: 'project 1234567890 model secret-model', details: [{ violations: [{ quotaId: 'PerDay', quotaValue: '20', quotaDimensions: { model: 'secret-model' } }] }] },
    })));
    expect(text).toBe('RESOURCE_EXHAUSTED; quota PerDay limit 20');
    expect(text).not.toMatch(/1234567890|secret-model/);
  });

  it.each([[null], [{}], ['text'], [{ error: { details: 'x' } }]])('says "no details" for %j', (body) => {
    expect(describeRateLimit(body)).toBe('no details');
  });
});
