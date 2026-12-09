// Wiring pins: the officer's draft list shows each body through bodyForStatus (never the raw stored body), and the
// intake form's saved notice uses the heading component. The pages are read as text, so a change to either fails here.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

describe('the draft list and the saved notice are wired to their helpers', () => {
  it('officer-pages renders every draft body through bodyForStatus, not the raw stored body', () => {
    const page = read('officer-pages.tsx');
    expect(page).toContain('bodyForStatus(d.body, d.status, lang, d.kind, view.status)');
    expect(page).not.toMatch(/\{d\.body\}/);
  });

  it('intake-form shows the saved notice through SavedHeading', () => {
    const form = read('intake-form.tsx');
    expect(form).toContain('<SavedHeading lang={lang} />');
  });
});
