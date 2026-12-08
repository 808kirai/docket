import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { FLAG_KEY, parseCheck, uploadCodeOf, uploadErrorKey, uploadErrorOf, uploadFlag, type UploadCode, type UploadFlag } from './upload';

describe('the stored statement_check value, read back from the database', () => {
  it('returns each of the three flags as it was stored', () => {
    expect(parseCheck('ok')).toBe('ok');
    expect(parseCheck('inconsistent')).toBe('inconsistent');
    expect(parseCheck('unchecked')).toBe('unchecked');
  });

  it('returns null for anything else, including null and undefined', () => {
    for (const value of [null, undefined, '', 'OK', 'verified', 'fake', 'fraud', 1, true, {}, ['ok']]) {
      expect(parseCheck(value), JSON.stringify(value)).toBeNull();
    }
  });
});

describe('the upload result codes', () => {
  it('a code from the page is accepted only if it is one of ours', () => {
    expect(uploadCodeOf('wrong_password')).toBe('wrong_password');
    expect(uploadCodeOf('already_uploaded')).toBe('already_uploaded');
    expect(uploadCodeOf('done')).toBeNull();
    expect(uploadCodeOf('<script>')).toBeNull();
    expect(uploadCodeOf(undefined)).toBeNull();
  });

  it('every code has a message in English and in Kiswahili', () => {
    const codes = ['password_needed', 'wrong_password', 'not_a_pdf', 'file_too_large', 'docsvc_not_available', 'docsvc_failed', 'storage_failed', 'db_failed', 'forbidden', 'no_file', 'bad_request', 'already_uploaded'] as UploadCode[];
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

describe('the page shows refusals from its query string only; a result comes from the database', () => {
  it('a refusal is its code', () => {
    expect(uploadErrorOf({ upload: 'wrong_password' })).toBe('wrong_password');
  });

  it('a success in the address is not a result: the page shows nothing from it', () => {
    expect(uploadErrorOf({ upload: 'done' })).toBeNull();
    expect(uploadErrorOf({})).toBeNull();
  });

  it('anything that is not one of our codes is shown as nothing', () => {
    expect(uploadErrorOf({ upload: 'drop table' })).toBeNull();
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
