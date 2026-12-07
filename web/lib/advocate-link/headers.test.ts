import { describe, expect, it } from 'vitest';
import nextConfig, { ANSWER_PAGE_HEADERS } from '../../next.config';

describe('the answer page headers', () => {
  it('are no-store, no referrer and noindex, on both language routes', async () => {
    const rules = await nextConfig.headers!();
    const sources = rules.filter((r) => r.source === '/respond/:token' || r.source === '/sw/respond/:token');
    expect(sources.map((r) => r.source).sort()).toEqual(['/respond/:token', '/sw/respond/:token']);
    for (const rule of sources) {
      const map = Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
      expect(map['Cache-Control']).toBe('no-store');
      expect(map['Referrer-Policy']).toBe('no-referrer');
      expect(map['X-Robots-Tag']).toBe('noindex, nofollow');
    }
    expect(ANSWER_PAGE_HEADERS).toHaveLength(3);
  });
});
