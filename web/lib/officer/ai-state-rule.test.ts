// The two states for a request the rules answered themselves: nothing is stored, so the page points to the screening
// panel instead of saying "stored below". Neither state reads the case.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Rest } from '../advocate-link/rest';
import { t } from '../i18n';
import { aiStateOf } from './ai-state';

const CASE_ID = '22222222-2222-4222-8222-222222222222';

function rest(): { rest: Rest; reads: number } {
  const box = { reads: 0, rest: null as unknown as Rest };
  box.rest = { select: async () => { box.reads += 1; return []; } } as unknown as Rest;
  return box;
}

describe('aiStateOf for rule outcomes', () => {
  it('maps ai=rule and ai=both without reading the case', async () => {
    const r = rest();
    expect(await aiStateOf(r.rest, CASE_ID, 'rule')).toBe('rule');
    expect(await aiStateOf(r.rest, CASE_ID, 'both')).toBe('both');
    expect(r.reads).toBe(0);
  });
});

describe.each(['en', 'sw'] as const)('the lines in %s', (lang) => {
  it('exist, differ from "stored below", and name the screening panel by its title', () => {
    for (const key of ['officer.ai.rule', 'officer.ai.both'] as const) {
      const line = t(lang, key);
      expect(line).not.toBe('');
      expect(line).not.toBe(key);
      expect(line).not.toBe(t(lang, 'officer.ai.asked'));
      expect(line).toContain(t(lang, 'officer.screening.title'));
    }
    expect(t(lang, 'officer.ai.rule')).not.toBe(t(lang, 'officer.ai.both'));
  });
});

describe('the English lines', () => {
  it('read as written', () => {
    expect(t('en', 'officer.ai.rule')).toBe('The rules already answer this case, so no suggestion is stored. See "Respondent screening (a suggestion)" below.');
    expect(t('en', 'officer.ai.both')).toBe('The rules show more than one option here, so no suggestion is stored. You choose: see "Respondent screening (a suggestion)" below.');
  });
});

describe('the panel', () => {
  it('shows each line for its own state only', () => {
    const panel = readFileSync(new URL('../../components/officer-pages.tsx', import.meta.url), 'utf8');
    expect(panel).toContain('{aiState === "rule" ? <p role="status" className="text-sm">{k(lang, "officer.ai.rule")}</p> : null}');
    expect(panel).toContain('{aiState === "both" ? <p role="status" className="text-sm">{k(lang, "officer.ai.both")}</p> : null}');
    expect(panel.match(/officer\.ai\.rule"/g)).toHaveLength(1);
    expect(panel.match(/officer\.ai\.both"/g)).toHaveLength(1);
  });
});
