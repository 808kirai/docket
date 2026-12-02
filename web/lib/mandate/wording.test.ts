// The R20 flag and the other mandate words. "Fraud" is never shown in the UI (CLAUDE.md).
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';

const keys = (messages: Record<string, string>) => Object.keys(messages).filter((k) => k.startsWith('mandate.'));

describe('the mandate wording', () => {
  it('the R20 flag uses the rule\'s own words, and no accusation', () => {
    expect(en['mandate.flag.R20_FORGERY_OR_FRAUD']).toContain('publicly disputed');
    for (const messages of [en, sw]) {
      for (const key of keys(messages)) expect(messages[key as keyof typeof messages], key).not.toMatch(/fraud|fake|forg|guilty/i);
    }
  });

  it('the R15 not-on-Roll flag does not say the complaint is out of scope, because a firm-linked person is in scope', () => {
    for (const messages of [en, sw]) {
      const text = messages['mandate.flag.R15_NOT_ON_ROLL' as keyof typeof messages];
      expect(text).not.toMatch(/out of scope|not in scope|outside (the )?(scope|mandate)|nje ya mamlaka|haiko ndani/i);
    }
    expect(en['mandate.flag.R15_NOT_ON_ROLL']).toContain('Check whether this complaint is in scope');
  });

  it('en and sw have the same mandate keys, and every string is filled', () => {
    expect(keys(sw).sort()).toEqual(keys(en).sort());
    for (const key of keys(en)) expect((sw as Record<string, string>)[key]!.length).toBeGreaterThan(0);
  });
});
