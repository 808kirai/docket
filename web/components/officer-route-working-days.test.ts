// R03: the route form has a labelled working-days field (default 10, from 1 to 60), its hint, and the two refusals
// it can come back with, in English and Kiswahili. The default and the limit are app values, never shown as law.
// The page imports path aliases vitest does not resolve, so its source is read as text (as officer-unreadable.test.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_SETTINGS } from '../lib/config/app-settings';
import { t } from '../lib/i18n';
import { DEFAULT_ADVOCATE_RESPONSE_DAYS } from '../lib/rules/constants';

const page = readFileSync(new URL('./officer-pages.tsx', import.meta.url), 'utf8');
const routeForm = /<form action=\{routeAction\}[\s\S]*?<\/form>/.exec(page)?.[0] ?? '';

describe('the working-days field on the route form', () => {
  it('is a labelled whole-number field inside the route form: default 10, from 1 to 60, required', () => {
    const input = /<input id="working-days"[\s\S]*?\/>/.exec(routeForm)?.[0] ?? '';
    expect(input).toContain('type="number"');
    expect(input).toContain('name="workingDays"');
    expect(input).toContain('min={1}');
    expect(input).toContain('max={APP_SETTINGS.maxAnswerWorkingDays}');
    expect(input).toContain('step={1}');
    expect(input).toContain('inputMode="numeric"');
    expect(input).toContain('defaultValue={DEFAULT_ADVOCATE_RESPONSE_DAYS.days}');
    expect(input).toMatch(/\brequired\b/);
    expect(input).toContain('aria-describedby="working-days-hint"');
    expect(routeForm).toContain('<label htmlFor="working-days"');
    expect(routeForm).toContain('k(lang, "officer.case.working_days")');
    expect(routeForm).toContain('<p id="working-days-hint"');
    expect(routeForm).toContain('k(lang, "officer.case.working_days_hint")');
    expect(APP_SETTINGS.maxAnswerWorkingDays).toBe(60);
    expect(DEFAULT_ADVOCATE_RESPONSE_DAYS.days).toBe(10);
  });

  it('shows each refusal in the route form, and keeps them out of the generic line at the top', () => {
    expect(routeForm).toContain('error === "working_days" ? <p role="alert"');
    expect(routeForm).toContain('k(lang, "officer.error.working_days")');
    expect(routeForm).toContain('error === "answer_open" ? <p role="alert"');
    expect(routeForm).toContain('k(lang, "officer.error.answer_deadline_open")');
    expect(page).toContain('const ROUTE_FORM_ERRORS: readonly string[] = ["working_days", "answer_open"];');
    expect(page).toContain('{error && !ROUTE_FORM_ERRORS.includes(error) ? <p role="alert">');
  });

  for (const lang of ['en', 'sw'] as const) {
    it(`${lang}: the words match the approved text and say 1 to 60 and the default 10`, () => {
      expect(t(lang, 'officer.error.working_days')).toContain('1');
      expect(t(lang, 'officer.error.working_days')).toContain('60');
      expect(t(lang, 'officer.case.working_days_hint')).toContain('10');
    });

    it(`${lang}: the field's words never cite a section or call the limit a legal requirement`, () => {
      for (const key of ['officer.case.working_days', 'officer.case.working_days_hint', 'officer.error.working_days', 'officer.error.answer_deadline_open'] as const) {
        expect(t(lang, key)).not.toMatch(/s\.\s?\d|section|kifungu|law|sheria|statut/i);
      }
    });
  }

  it('the exact approved words, in English and Kiswahili', () => {
    expect(t('en', 'officer.case.working_days')).toBe('Working days to answer');
    expect(t('sw', 'officer.case.working_days')).toBe('Siku za kazi za kujibu');
    expect(t('en', 'officer.case.working_days_hint')).toBe('Default 10. You may change it. Used only when you call for an answer.');
    expect(t('sw', 'officer.case.working_days_hint')).toBe('Kwa kawaida ni siku 10. Unaweza kubadilisha. Hutumika tu unapoomba jibu.');
    expect(t('en', 'officer.error.working_days')).toBe('Enter a whole number of working days, from 1 to 60.');
    expect(t('sw', 'officer.error.working_days')).toBe('Weka idadi kamili ya siku za kazi, kuanzia 1 hadi 60.');
    expect(t('en', 'officer.error.answer_deadline_open')).toBe('An answer period is already open on this case. Nothing was changed.');
    expect(t('sw', 'officer.error.answer_deadline_open')).toBe('Muda wa kujibu tayari uko wazi kwa kesi hii. Hakuna kilichobadilishwa.');
  });
});
