import { describe, expect, it } from 'vitest';
import { APP_SETTINGS } from './app-settings';
import { UPLOAD_BODY_LIMIT_BYTES } from './upload-limits';

describe('the upload body limit', () => {
  it('is bigger than the statement cap, so a file at the cap still reaches the action', () => {
    expect(UPLOAD_BODY_LIMIT_BYTES).toBeGreaterThan(APP_SETTINGS.statementMaxBytes);
  });

  it('is not so large that a much bigger file is accepted by the server before the check', () => {
    expect(UPLOAD_BODY_LIMIT_BYTES).toBeLessThan(APP_SETTINGS.statementMaxBytes * 2);
  });
});
