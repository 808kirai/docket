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

  it('en and sw have the same mandate keys, and every string is filled', () => {
    expect(keys(sw).sort()).toEqual(keys(en).sort());
    for (const key of keys(en)) expect((sw as Record<string, string>)[key]!.length).toBeGreaterThan(0);
  });
});
