import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { FLAG_KEY, uploadCodeOf, uploadErrorKey, uploadFlag, uploadStatusOf, type UploadCode, type UploadFlag } from './upload';

describe('the upload result codes', () => {
  it('a code from the page is accepted only if it is one of ours', () => {
    expect(uploadCodeOf('wrong_password')).toBe('wrong_password');
    expect(uploadCodeOf('done')).toBeNull();
    expect(uploadCodeOf('<script>')).toBeNull();
    expect(uploadCodeOf(undefined)).toBeNull();
  });

  it('every code has a message in English and in Kiswahili', () => {
    const codes = ['password_needed', 'wrong_password', 'not_a_pdf', 'file_too_large', 'docsvc_not_available', 'docsvc_failed', 'storage_failed', 'db_failed', 'forbidden', 'no_file', 'bad_request'] as UploadCode[];
    for (const code of codes) {
      const key = uploadErrorKey(code);
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(sw[key], `sw ${key}`).toBeTruthy();
    }
  });

  it('the upload wording never says fake, fraud, rejected by AI or verified authentic', () => {
    for (const [key, value] of [...Object.entries(en), ...Object.entries(sw)]) {
      if (!key.startsWith('officer.upload.')) continue;
      expect(value, key).not.toMatch(/\bfake\b|\bfraud\b|rejected by AI|verified authentic/i);
    }
  });
});

describe('what the page shows after an upload, from its query string', () => {
  it('a finished upload shows its flag and the two counts', () => {
    expect(uploadStatusOf({ upload: 'done', flag: 'inconsistent', rows: '12', skipped: '2' })).toEqual({ kind: 'done', flag: 'inconsistent', rows: 12, skipped: 2 });
  });

  it('a finished upload with a flag, or counts, that are not ours is shown as nothing', () => {
    expect(uploadStatusOf({ upload: 'done', flag: 'verified', rows: '1', skipped: '0' })).toBeNull();
    expect(uploadStatusOf({ upload: 'done', flag: 'ok', rows: '1e3', skipped: '0' })).toBeNull();
    expect(uploadStatusOf({ upload: 'done', flag: 'ok', rows: '-1', skipped: '0' })).toBeNull();
    expect(uploadStatusOf({ upload: 'done', flag: 'ok', skipped: '0' })).toBeNull();
  });

  it('a refusal is its code', () => {
    expect(uploadStatusOf({ upload: 'wrong_password' })).toEqual({ kind: 'error', code: 'wrong_password' });
    expect(uploadStatusOf({ upload: 'drop table' })).toBeNull();
    expect(uploadStatusOf({})).toBeNull();
  });
});

describe('the flag on a parsed statement comes from the parser\'s own checks', () => {
  const base = { reconciled: true, totals_match: true, checked_links: 4 };

  it('is ok when no break was found and the totals agree', () => {
    expect(uploadFlag(base)).toBe('ok');
  });

  it('is inconsistent when a balance link breaks, or the totals disagree', () => {
    expect(uploadFlag({ ...base, reconciled: false })).toBe('inconsistent');
    expect(uploadFlag({ ...base, totals_match: false })).toBe('inconsistent');
  });

  it('is unchecked when nothing could be compared, even with no break found', () => {
    expect(uploadFlag({ ...base, checked_links: 0 })).toBe('unchecked');
  });

  it('a statement with no printed totals is not inconsistent because of them', () => {
    expect(uploadFlag({ ...base, totals_match: null })).toBe('ok');
  });

  it('the flag words are the ones the product uses, and each has a message', () => {
    const flags: UploadFlag[] = ['ok', 'inconsistent', 'unchecked'];
    for (const flag of flags) {
      expect(en[FLAG_KEY[flag]]).toBeTruthy();
      expect(sw[FLAG_KEY[flag]]).toBeTruthy();
    }
  });
});
