// The referrer policy on pages that post a server action (the answer form, the tracker). With no-referrer, Chrome sends
// Origin: null on the form POST and Next rejects it ("Invalid Server Actions request"). So these pages must not use
// no-referrer, in the header or in the page metadata. same-origin keeps the token URL off other sites.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const POSTING_PAGES = [
  'app/(en)/respond/[token]/page.tsx',
  'app/(sw)/sw/respond/[token]/page.tsx',
  'app/(en)/track/page.tsx',
  'app/(sw)/sw/track/page.tsx',
];

describe('the referrer policy on pages that post', () => {
  it.each(POSTING_PAGES)('%s does not send no-referrer in its metadata', (path) => {
    const text = read(`../${path}`);
    expect(text).toContain('referrer: "same-origin"');
    expect(text).not.toContain('"no-referrer"');
  });

  it('the answer and tracker headers do not send no-referrer, and keep the token off other sites', async () => {
    const rules = await nextConfig.headers!();
    for (const source of ['/respond/:token', '/sw/respond/:token', '/track', '/sw/track']) {
      const rule = rules.find((r) => r.source === source);
      expect(rule, source).toBeDefined();
      const policy = rule!.headers.find((h) => h.key === 'Referrer-Policy')?.value;
      expect(policy, source).toBe('same-origin');
    }
  });
});
