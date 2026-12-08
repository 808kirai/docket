import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { APP_SETTINGS } from './app-settings';

describe('the statement upload limits', () => {
  it('the server-action body limit Next is given is the statement cap plus the margin, in whole megabytes', () => {
    const limit = nextConfig.experimental?.serverActions?.bodySizeLimit;
    expect(typeof limit).toBe('string');
    const megabytes = Number(String(limit).replace(/mb$/, ''));
    expect(String(limit).endsWith('mb')).toBe(true);
    const bytes = megabytes * 1024 * 1024;
    expect(bytes).toBeGreaterThanOrEqual(APP_SETTINGS.statementMaxBytes + APP_SETTINGS.statementRequestMarginBytes);
    expect(bytes).toBeLessThan((APP_SETTINGS.statementMaxBytes + APP_SETTINGS.statementRequestMarginBytes) * 2);
  });
});
