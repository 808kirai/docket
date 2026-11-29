import { describe, it, expect } from 'vitest';
import en from './en.json';
import sw from './sw.json';
import { LANGS, t, type MessageKey } from './index';

const ALL = { en, sw } as const;
// Keys whose text is genuinely the same in both languages. Language names in the switch are
// written in their own language ("English", "Kiswahili"), whichever page you are on.
const SAME_IN_BOTH: readonly string[] = ["lang.name.en", "lang.name.sw"];

describe('i18n: every user-facing string exists in English and Kiswahili', () => {
  it('en.json and sw.json have exactly the same keys', () => {
    expect(Object.keys(sw).sort()).toEqual(Object.keys(en).sort());
  });
  it('no string is empty in either language', () => {
    for (const [lang, messages] of Object.entries(ALL)) {
      for (const [key, value] of Object.entries(messages)) {
        expect(value.trim().length, `${lang}:${key}`).toBeGreaterThan(0);
      }
    }
  });
  it('no Kiswahili string is an untranslated copy of the English', () => {
    for (const key of Object.keys(en) as MessageKey[]) {
      if (!SAME_IN_BOTH.includes(key)) expect(sw[key], key).not.toBe(en[key]);
    }
  });
  it('t() returns the right string for every key in both languages', () => {
    for (const lang of LANGS) {
      for (const key of Object.keys(en) as MessageKey[]) expect(t(lang, key)).toBe(ALL[lang][key]);
    }
  });
});
