// Every path carries the security headers: no framing by another site, no file-type guessing, no camera, microphone,
// location, payment or USB access. Read from the real next.config, so removing the rule fails this test. Referrer and
// cache rules stay per page: the global rule must not set them, or it would mask the per-page ones.
import { describe, expect, it } from 'vitest';
import nextConfig, { SECURITY_HEADERS } from '../../next.config';

describe('the global security headers', () => {
  it('apply to every path', async () => {
    const rules = await nextConfig.headers!();
    const global = rules.filter((r) => r.source === '/:path*');
    expect(global).toHaveLength(1);
    expect(global[0].headers).toEqual(SECURITY_HEADERS);
  });

  it('forbid framing, sniffing and device access', () => {
    const map = Object.fromEntries(SECURITY_HEADERS.map((h) => [h.key, h.value]));
    expect(map['X-Frame-Options']).toBe('DENY');
    expect(map['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(map['X-Content-Type-Options']).toBe('nosniff');
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
      expect(map['Permissions-Policy']).toContain(`${feature}=()`);
    }
  });

  it('leave referrer and cache rules to each page', () => {
    const keys = SECURITY_HEADERS.map((h) => h.key.toLowerCase());
    expect(keys).not.toContain('referrer-policy');
    expect(keys).not.toContain('cache-control');
  });

  it('keep the per-page answer and tracker rules', async () => {
    const sources = (await nextConfig.headers!()).map((r) => r.source);
    for (const source of ['/respond/:token', '/sw/respond/:token', '/track', '/sw/track']) {
      expect(sources).toContain(source);
    }
  });
});
