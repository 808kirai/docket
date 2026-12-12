// The suggestion panel's line for a case with no complaint text, in both languages, and both case pages getting the
// panel's state from aiStateOf. The pages and the panel are read as text, like the other wiring pins.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from '../lib/i18n';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the panel', () => {
  const panel = read('./officer-pages.tsx');

  it('shows the no-text line once, for that state only, and keeps the general line for "failed"', () => {
    expect(panel).toContain('{aiState === "no_text" ? <p role="alert" className="text-sm">{k(lang, "officer.ai.no_text")}</p> : null}');
    expect(panel.match(/officer\.ai\.no_text/g)).toHaveLength(1);
    expect(panel).toContain('{aiState === "failed" ? <p role="alert" className="text-sm">{k(lang, "officer.ai.failed")}</p> : null}');
  });
});

describe.each(['en', 'sw'] as const)('the line in %s', (lang) => {
  it('is its own sentence, not the general failure line', () => {
    expect(t(lang, 'officer.ai.no_text')).not.toBe('');
    expect(t(lang, 'officer.ai.no_text')).not.toBe(t(lang, 'officer.ai.failed'));
  });
});

describe('the English line says what was asked for', () => {
  it('reads as written', () => {
    expect(t('en', 'officer.ai.no_text')).toBe('There is no complaint text on this case to suggest from.');
  });
});

describe('both case pages get the panel state from aiStateOf', () => {
  it.each([
    ['en', '../app/(en)/staff/cases/[id]/page.tsx'],
    ['sw', '../app/(sw)/sw/staff/cases/[id]/page.tsx'],
  ])('%s', (_lang, path) => {
    const page = read(path);
    expect(page).toContain('const aiState = await aiStateOf(await officerRest(), id, query.ai);');
    expect(page).toContain('aiState={aiState}');
    expect(page).not.toContain('query.ai === "0" ? "failed"');
  });
});
