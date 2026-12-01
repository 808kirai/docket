import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { NOT_ADVOCATE_REDIRECTS } from '../rules/constants';
import { MANUAL_LINKS } from './manual-links';
import type { PractisingStatus, VerificationErrorCode } from './types';

// Only these two sites are official sources (read on 2026-12-01, cited in manual-links.ts).
const OFFICIAL_HOSTS = ['online.lsk.or.ke', 'judiciary.go.ke'];

describe('manual-check links', () => {
  const all = Object.entries(MANUAL_LINKS).flatMap(([adapter, links]) => links.map((link) => ({ adapter, ...link })));

  it('each adapter has at least one link', () => {
    expect(Object.keys(MANUAL_LINKS).sort()).toEqual(['judiciary_manual', 'lsk_manual']);
    for (const links of Object.values(MANUAL_LINKS)) expect(links.length).toBeGreaterThan(0);
  });

  it('every link is https on an official host, with no login details, query or fragment', () => {
    for (const { url } of all) {
      const parsed = new URL(url);
      expect(parsed.protocol, url).toBe('https:');
      expect(OFFICIAL_HOSTS, url).toContain(parsed.hostname);
      expect(parsed.username + parsed.password + parsed.search + parsed.hash, url).toBe('');
    }
  });

  it('every label exists in English and Kiswahili', () => {
    for (const { labelKey } of all) {
      expect(en, labelKey).toHaveProperty([labelKey]);
      expect(sw, labelKey).toHaveProperty([labelKey]);
    }
  });
});

describe('verification strings', () => {
  const both = (key: string) => {
    expect(en, key).toHaveProperty([key]);
    expect(sw, key).toHaveProperty([key]);
  };

  it('every R15 flag, status and error code has its words in both languages', () => {
    for (const code of ['R15_NOT_ON_ROLL', 'R15_NO_CURRENT_PC', 'R15_VERIFICATION_PENDING']) both(`verification.flag.${code}`);
    for (const key of ['question', 'current', 'notCurrent', 'notChecked']) both(`verification.certificate.${key}`);
    for (const key of ['none', 'notOnRoll']) both(`verification.choose.${key}`);
    for (const status of ['active', 'inactive', 'unknown'] satisfies PractisingStatus[]) both(`verification.status.${status}`);
    const errors: VerificationErrorCode[] = [
      'officer_required', 'choice_required', 'choice_not_a_candidate', 'choice_does_not_fit_lookup', 'query_name_required', 'admission_no_required',
    ];
    for (const code of errors) both(`verification.error.${code}`);
    for (const outcome of ['none', 'single', 'ambiguous']) both(`verification.outcome.${outcome}`);
  });

  it('the redirect sentence names every body the rule redirects to', () => {
    const sentence = en['verification.suggestRedirect'];
    for (const body of NOT_ADVOCATE_REDIRECTS) expect(sentence).toContain(body);
    expect(sw['verification.suggestRedirect']).toContain('Law Society of Kenya');
  });

  // The certificate is the officer's question, so only its own words (and the flag) speak of it: a register
  // status, an outcome or a choice never does.
  it('speaks of the practising certificate only in its question, its answers and its flag', () => {
    const own = (key: string) => key.startsWith('verification.certificate.') || key === 'verification.flag.R15_NO_CURRENT_PC';
    for (const [key, text] of [...Object.entries(en), ...Object.entries(sw)]) {
      if (key.startsWith('verification.') && !own(key)) expect(text, key).not.toMatch(/certificate|cheti/i);
    }
  });

  it('never calls anyone fake, fraudulent or rejected', () => {
    for (const [key, text] of [...Object.entries(en), ...Object.entries(sw)]) {
      if (key.startsWith('verification.')) expect(text, key).not.toMatch(/fake|fraud|reject|authentic|bandia|ghushi|kataliwa/i);
    }
  });
});
