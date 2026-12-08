// The limiter key for a case is a hash: the reference itself never sits in the attempt counter's memory as text.
import { describe, expect, it } from 'vitest';
import { trackingKey } from './track';

describe('the tracker limiter key', () => {
  it('is a hash that does not contain the reference text', () => {
    const ref = 'ACC/2026/000001';
    const key = trackingKey(ref);
    expect(key).not.toContain(ref);
    expect(key).not.toContain('2026/000001');
    expect(key).toMatch(/^track:[0-9a-f]{64}$/);
  });
});
