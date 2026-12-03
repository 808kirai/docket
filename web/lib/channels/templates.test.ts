import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { isGsm7, gsm7Length, SINGLE_SEGMENT } from './gsm7';
import { CASE_STATUSES, type CaseStatus } from './status';
import { formatDate, renderSms, smsLanguage, statusTemplateCode, type SmsCode } from './templates';

const CODES: SmsCode[] = ['reminder_50', 'reminder_90', 'deadline_moved'];
const LANGS = ['en', 'sw'] as const;
// The longest reference and the longest date the templates can take.
const LONGEST_REF = 'ACC/9999/999999';
const LONGEST_DATE = '9999-12-31';

describe('SMS templates', () => {
  it('fills the reference and the date as dd/mm/yyyy', () => {
    expect(formatDate('2026-12-02')).toBe('02/12/2026');
    expect(renderSms('en', 'reminder_50', { ref: 'ACC/2026/000001', date: '2026-12-09' }))
      .toBe('ACC reminder: a response on case ACC/2026/000001 is due by 09/12/2026. Use your secure link to respond.');
  });

  it('every WP11 code has a text in English and in Kiswahili', () => {
    for (const code of CODES) for (const lang of LANGS) {
      const text = renderSms(lang, code, { ref: 'ACC/2026/000001', date: '2026-12-09' });
      expect(text.length, `${lang}:${code}`).toBeGreaterThan(20);
    }
  });

  it('a status SMS exists for every complainant-visible status, in both languages', () => {
    for (const status of CASE_STATUSES) for (const lang of LANGS) {
      expect(renderSms(lang, 'status' as SmsCode, { ref: 'ACC/2026/000001', status })).toContain('ACC/2026/000001');
    }
  });

  it('status codes are recorded per status, so the audit says which one was sent', () => {
    expect(statusTemplateCode('awaiting_advocate')).toBe('status_awaiting_advocate');
  });

  it('refuses a malformed reference, a missing date and a missing status', () => {
    expect(() => renderSms('en', 'reminder_50', { ref: 'ACC/26/1', date: '2026-12-09' })).toThrow('bad reference');
    expect(() => renderSms('en', 'reminder_50', { ref: 'ACC/2026/000001' })).toThrow('date is needed');
    expect(() => renderSms('en', 'status' as SmsCode, { ref: 'ACC/2026/000001' })).toThrow('status is needed');
    expect(() => formatDate('02/12/2026')).toThrow('YYYY-MM-DD');
  });

  it('no message uses a word that accuses or that says a complaint was rejected', () => {
    for (const messages of [en, sw]) {
      for (const [key, value] of Object.entries(messages)) {
        if (key.startsWith('channel.')) expect(value, key).not.toMatch(/fraud|fake|forg|guilty|rejected|kataa/i);
      }
    }
  });

  it('property: at the longest reference, date and status, every text is one GSM-7 segment in both languages', () => {
    const codes: { code: SmsCode; date: string }[] = CODES.map((code) => ({ code, date: LONGEST_DATE }));
    for (const lang of LANGS) {
      for (const { code, date } of codes) {
        const text = renderSms(lang, code, { ref: LONGEST_REF, date });
        expect(isGsm7(text), `${lang}:${code}`).toBe(true);
        expect(gsm7Length(text), `${lang}:${code}`).toBeLessThanOrEqual(SINGLE_SEGMENT);
      }
      for (const status of CASE_STATUSES) {
        const text = renderSms(lang, 'status' as SmsCode, { ref: LONGEST_REF, status: status as CaseStatus });
        expect(isGsm7(text), `${lang}:${status}`).toBe(true);
        expect(gsm7Length(text), `${lang}:${status}`).toBeLessThanOrEqual(SINGLE_SEGMENT);
      }
    }
  });

  it('property: a random valid reference, date and status always fill every placeholder', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 9999 }), fc.integer({ min: 0, max: 999999 }),
      fc.constantFrom(...CASE_STATUSES), fc.constantFrom(...LANGS),
      (year, n, status, lang) => {
        const ref = `ACC/${String(year).padStart(4, '0')}/${String(n).padStart(6, '0')}`;
        const text = renderSms(lang, 'status' as SmsCode, { ref, status });
        expect(text).not.toMatch(/[{}]/);
        expect(text).toContain(ref);
      },
    ));
  });
});

describe('the language an SMS is sent in', () => {
  it('a status SMS uses the case language', () => {
    expect(smsLanguage('status' as SmsCode, 'sw')).toBe('sw');
    expect(smsLanguage('status' as SmsCode, 'en')).toBe('en');
  });
  it('reminders and deadline notices go to the advocate in English, whatever the case language', () => {
    for (const code of CODES) expect(smsLanguage(code, 'sw'), code).toBe('en');
  });
});
