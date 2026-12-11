// The tracker pages carry the same headers as the answer page: no caching, no referrer, not indexed. Read from the
// real next.config, so deleting a rule fails this test. (The answer page's own test is advocate-link/headers.test.ts.)
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';

describe('the tracker page headers', () => {
  it('are no-store, no referrer and noindex, on both language routes', async () => {
    const rules = await nextConfig.headers!();
    for (const source of ['/track', '/sw/track']) {
      const rule = rules.find((r) => r.source === source);
      expect(rule, source).toBeDefined();
      const map = Object.fromEntries(rule!.headers.map((h) => [h.key, h.value]));
      expect(map['Cache-Control'], source).toBe('no-store');
      expect(map['Referrer-Policy'], source).toBe('same-origin');
      expect(map['X-Robots-Tag'], source).toBe('noindex, nofollow');
    }
  });
});
