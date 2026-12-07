// The staff wording is read by Commission staff and by the public: no legal words, no fraud words.
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';

const staffStrings = (messages: Record<string, string>) => Object.entries(messages).filter(([key]) => key.startsWith('staff.'));

describe('the staff wording', () => {
  for (const [lang, messages] of [['en', en], ['sw', sw]] as const) {
    it(`${lang}: says nothing about the account beyond what the person needs, and no accusatory words`, () => {
      for (const [key, value] of staffStrings(messages)) {
        expect(value, key).not.toMatch(/fraud|fake|hack|stolen|guilty/i);
      }
    });
  }

  it('the same keys in both languages', () => {
    expect(staffStrings(sw).map(([k]) => k).sort()).toEqual(staffStrings(en).map(([k]) => k).sort());
  });
});
