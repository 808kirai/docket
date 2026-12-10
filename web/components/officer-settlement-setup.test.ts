// The settlement form: both languages, no amount pre-filled, the error lines, and the saved line. Written with
// createElement so the file is a plain .ts that vitest runs.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../lib/i18n';
import { OfficerSettlementSetup } from './officer-settlement-setup';

const render = (lang: 'en' | 'sw', result: string | null) =>
  renderToStaticMarkup(createElement(OfficerSettlementSetup, { lang, caseId: 'c1', result, action: async () => {} }));

describe('OfficerSettlementSetup', () => {
  it('shows the form in both languages, with three instalment rows and nothing typed in', () => {
    for (const lang of ['en', 'sw'] as const) {
      const html = render(lang, null);
      expect(html).toContain(t(lang, 'officer.settlement.title'));
      expect((html.match(/name="amount"/g) ?? []).length).toBe(3);
      expect((html.match(/name="lastDay"/g) ?? []).length).toBe(3);
      expect(html).not.toMatch(/name="amount"[^>]*value=/);
      expect(html).toContain('name="terms"');
    }
  });

  it('shows the error line for a refusal code, and the saved line after a save', () => {
    expect(render('en', 'not_whole_shillings')).toContain(t('en', 'officer.settlement.error.not_whole_shillings'));
    expect(render('en', 'not_whole_shillings')).toContain('role="alert"');
    expect(render('sw', 'saved')).toContain(t('sw', 'officer.settlement.done'));
    expect(render('sw', 'saved')).not.toContain('name="amount"');
  });

  it('uses the generic save error for a code it does not know', () => {
    expect(render('en', 'something_new')).toContain(t('en', 'officer.settlement.error.save_failed'));
  });
});
