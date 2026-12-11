// The seeded help forms must be forms the app could have saved, and must give the suggestion something to work from.
import { describe, expect, it } from 'vitest';
import { helpFormSchema, type HelpForm } from '../intake/schema';
import { partiesOf } from '../intake/turn';
import { complaintText } from './case-suggest';
import { chunkText } from './corpus';
import { FIXTURE_SOURCES } from './fixture-corpus';
import { retrieve } from './retrieve';
import { BRIAN_FORM, DASHBOARD_FORM } from './seeded-complaint';

const CORPUS = FIXTURE_SOURCES.flatMap((s) => chunkText(s));

describe.each([['Brian', BRIAN_FORM], ['dashboard', DASHBOARD_FORM]] as const)('the %s help form', (_name, form) => {
  it('is a valid form: every field exists and holds a value of its type', () => {
    expect(helpFormSchema.parse(form)).toEqual(form);
  });

  it('has complaint text that finds legal text to quote', () => {
    const complaint = complaintText(form as HelpForm);
    expect(complaint).not.toBe('');
    expect(retrieve(complaint, CORPUS, 6).length).toBeGreaterThan(0);
  });

  it('holds no number: no phone, ID or amount', () => {
    expect(JSON.stringify(Object.values(form))).not.toMatch(/\d/);
  });
});

describe('Brian\'s form', () => {
  it('names the people, so their names are redacted before any model call', () => {
    expect(partiesOf(BRIAN_FORM as HelpForm)).toEqual([
      { role: 'COMPLAINANT', names: ['Brian Otieno'] },
      { role: 'ADVOCATE', names: ['Kielelezo'] },
    ]);
  });
});
