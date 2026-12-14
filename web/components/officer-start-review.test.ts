// The "Start the money review" button on the officer's case page: shown only while the case is advocate_responded,
// in English and Kiswahili, placed on CasePage and passed in by both case routes. Written with createElement (no JSX),
// so the file is a plain .ts that vitest runs. CasePage and the routes are read as text, like the other wiring pins.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { StartMoneyReview } from './officer-start-review';
import { t, type Lang } from '../lib/i18n';
import { CASE_STATUSES } from '../lib/rules/constants';
import type { CaseStatus } from '../lib/rules/types';

const CASE_ID = '22222222-2222-4222-8222-222222222222';
const noop = async () => {};
const button = (lang: Lang, status: CaseStatus) =>
  renderToStaticMarkup(createElement(StartMoneyReview, { lang, caseId: CASE_ID, status, action: noop }));
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe.each(['en', 'sw'] as const)('the start button in %s', (lang) => {
  const label = t(lang, 'officer.case.start_review');

  it('has its own label and its own error line', () => {
    expect(label).not.toBe('');
    expect(label).not.toBe(t(lang === 'en' ? 'sw' : 'en', 'officer.case.start_review'));
    expect(t(lang, 'officer.error.start_review')).not.toBe('');
    expect(t(lang, 'officer.error.start_review')).not.toBe(t(lang, 'officer.error.not_recorded'));
  });

  it('shows once while the case is advocate_responded, with the case and the language', () => {
    const html = button(lang, 'advocate_responded');
    expect(html.split(`>${label}</button>`)).toHaveLength(2);
    expect(html).toContain('type="submit"');
    expect(html).toContain(`name="caseId" value="${CASE_ID}"`);
    expect(html).toContain(`name="lang" value="${lang}"`);
  });

  it('shows nothing at any other status', () => {
    const others = CASE_STATUSES.filter((s) => s !== 'advocate_responded');
    fc.assert(fc.property(fc.constantFrom(...others), (status) => button(lang, status) === ''));
  });
});

describe('the English words', () => {
  it('read as written', () => {
    expect(t('en', 'officer.case.start_review')).toBe('Start the money review');
  });
});

describe('CasePage places the button and its error line', () => {
  const page = read('./officer-pages.tsx');

  it('renders the button with the case status when it is given the action', () => {
    expect(page).toContain('{startReviewAction ? <StartMoneyReview lang={lang} caseId={view.id} status={view.status} action={startReviewAction} /> : null}');
  });

  it('maps error=start_review to its own line', () => {
    expect(page).toContain('error === "start_review" ? "officer.error.start_review"');
  });
});

describe('both case routes pass the action to CasePage', () => {
  it.each([
    ['en', '../app/(en)/staff/cases/[id]/page.tsx'],
    ['sw', '../app/(sw)/sw/staff/cases/[id]/page.tsx'],
  ])('%s', (_lang, path) => {
    const text = read(path);
    expect(text).toMatch(/import \{ startMoneyReview \} from "[^"]*start-review-action";/);
    expect(text).toContain('startReviewAction={startMoneyReview}');
  });
});
