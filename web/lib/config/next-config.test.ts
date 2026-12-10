// Pins the Next config keys that put the legal-text corpus in the deployed case pages. A build only shows a missing key
// by its absence from the trace, so this test fails at once if either case page loses its glob.
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';

describe('next.config.ts outputFileTracingIncludes', () => {
  const includes = (nextConfig.outputFileTracingIncludes ?? {}) as Record<string, string[]>;

  it('includes the bundled corpus for the English and Kiswahili staff case pages', () => {
    expect(includes['/staff/cases/[id]']).toContain('./lib/mandate/corpus/**/*');
    expect(includes['/sw/staff/cases/[id]']).toContain('./lib/mandate/corpus/**/*');
  });
});
