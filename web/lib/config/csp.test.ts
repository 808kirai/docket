// The Content-Security-Policy: this site only, no plugins, no other base or form target, never framed. The Vercel
// toolbar is allowed on preview deployments only, and 'unsafe-eval' in development only.
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './csp';

function directives(policy: string): Record<string, string[]> {
  return Object.fromEntries(policy.split(';').map((part) => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources];
  }));
}

const production = directives(contentSecurityPolicy({ dev: false, preview: false }));

describe('the content security policy', () => {
  it('keeps everything on this site in production', () => {
    expect(production['default-src']).toEqual(["'self'"]);
    expect(production['connect-src']).toEqual(["'self'"]);
    expect(production['font-src']).toEqual(["'self'"]);
    expect(production['img-src']).toEqual(["'self'", 'data:', 'blob:']);
    expect(production['script-src']).toEqual(["'self'", "'unsafe-inline'"]);
    expect(production['style-src']).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it('blocks plugins, frames, other base addresses and other form targets', () => {
    expect(production['object-src']).toEqual(["'none'"]);
    expect(production['frame-src']).toEqual(["'none'"]);
    expect(production['frame-ancestors']).toEqual(["'none'"]);
    expect(production['base-uri']).toEqual(["'self'"]);
    expect(production['form-action']).toEqual(["'self'"]);
  });

  it('never allows eval or another origin in production', () => {
    const policy = contentSecurityPolicy({ dev: false, preview: false });
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toContain('https:');
    expect(policy).not.toContain('*');
  });

  it('allows eval only in development', () => {
    expect(directives(contentSecurityPolicy({ dev: true, preview: false }))['script-src']).toContain("'unsafe-eval'");
  });

  it('allows the Vercel toolbar only on a preview deployment, and still never framing by others', () => {
    const preview = directives(contentSecurityPolicy({ dev: false, preview: true }));
    expect(preview['script-src']).toContain('https://vercel.live');
    expect(preview['frame-src']).toEqual(['https://vercel.live']);
    expect(preview['frame-ancestors']).toEqual(["'none'"]);
    expect(production['script-src']).not.toContain('https://vercel.live');
  });
});
