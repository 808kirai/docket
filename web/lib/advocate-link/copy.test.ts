// The advocate's page is legal text. It must not call the answer period statutory, must not present
// the app's default as law, and must not say what silence would mean.
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';

const respond = (messages: Record<string, string>) => Object.entries(messages).filter(([key]) => key.startsWith('respond.'));

describe('the advocate page wording', () => {
  for (const [lang, messages] of [['en', en], ['sw', sw]] as const) {
    it(`${lang}: never says statutory, default, or what silence means`, () => {
      for (const [key, value] of respond(messages)) {
        expect(value, key).not.toMatch(/statut|default|silence|s\.53|section 53/i);
      }
    });
  }

  it('gives every answer state and error code a sentence in both languages', () => {
    const keys = respond(en).map(([key]) => key);
    expect(keys).toEqual(expect.arrayContaining(['respond.state.used', 'respond.state.expired', 'respond.error.lines_mismatch', 'respond.position.dispute']));
    expect(respond(sw).map(([key]) => key).sort()).toEqual(keys.slice().sort());
  });
});
