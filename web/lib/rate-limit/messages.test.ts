// The words a refused request shows on the public forms, in English and Kiswahili. They ask the person to wait; they
// never cite a section or present the limit as a legal requirement.
import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { RATE_LIMITED_CODE, RATE_LIMITED_KEY, saveErrorKey, turnErrorKey } from './messages';

describe('the rate-limit words', () => {
  it('exist in English and Kiswahili, short and natural', () => {
    expect(t('en', RATE_LIMITED_KEY)).toBe('Too many tries. Wait a few minutes and try again.');
    expect(t('sw', RATE_LIMITED_KEY)).toBe('Umejaribu mara nyingi mno. Subiri dakika chache ujaribu tena.');
  });

  it('cite no law and give no number', () => {
    for (const lang of ['en', 'sw'] as const) {
      const words = t(lang, RATE_LIMITED_KEY);
      expect(words).not.toMatch(/section|kifungu|\bs\.\s?\d|\bact\b|sheria|\d/i);
    }
  });
});

describe('which words a failed save shows', () => {
  it('a refusal by the rate limit asks the person to wait, in both languages', () => {
    expect(saveErrorKey(RATE_LIMITED_CODE)).toBe(RATE_LIMITED_KEY);
    expect(t('en', saveErrorKey('rate_limited'))).toContain('Wait a few minutes');
    expect(t('sw', saveErrorKey('rate_limited'))).toContain('Subiri dakika chache');
  });

  it('keeps the earlier words for the other codes', () => {
    expect(saveErrorKey('not_ready')).toBe('intake.saveNotReady');
    expect(saveErrorKey('unavailable')).toBe('intake.saveError');
    expect(saveErrorKey('not_configured')).toBe('intake.saveError');
  });
});

describe('which words a failed chat turn shows', () => {
  it('429 asks the person to wait; anything else keeps the earlier words', () => {
    expect(turnErrorKey(429)).toBe(RATE_LIMITED_KEY);
    expect(t('sw', turnErrorKey(429))).toBe(t('sw', RATE_LIMITED_KEY));
    for (const status of [0, 400, 413, 500, 503]) expect(turnErrorKey(status)).toBe('intake.turnError');
  });
});
