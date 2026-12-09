import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';
import { signedKesText, sourceTargetOf } from './money-view';

describe('signed amounts on the money trail', () => {
  it('a positive figure reads as KSh with two decimals; a negative one has its sign in front', () => {
    expect(signedKesText(0)).toBe('KSh 0');
    expect(signedKesText(123450)).toBe('KSh 1,234.50');
    expect(signedKesText(-500)).toBe('−KSh 5');
  });

  it('a figure that is not a safe whole number is refused', () => {
    expect(() => signedKesText(1.5)).toThrow(RangeError);
    expect(() => signedKesText(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
  });
});

describe('where a source reference points', () => {
  it('a statement row points at its anchor on the case page', () => {
    expect(sourceTargetOf('doc:11111111-2222-3333-4444-555555555555#row:7')).toEqual({
      kind: 'statement', rowNo: 7, anchor: 'statement-row-7',
    });
  });

  it('a hand entry names its fixed source word', () => {
    expect(sourceTargetOf('manual:officer')).toEqual({ kind: 'manual', by: 'officer' });
  });

  it('anything else is unknown, not guessed', () => {
    expect(sourceTargetOf('doc:not-a-uuid#row:1')).toEqual({ kind: 'unknown' });
    expect(sourceTargetOf('manual:someone-else')).toEqual({ kind: 'unknown' });
  });
});

describe('the money trail words', () => {
  const keys = Object.keys(en).filter((key) => key.startsWith('officer.money.'));

  it('every money trail string exists in Kiswahili too', () => {
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) {
      expect(sw[key as keyof typeof sw], key).toBeTruthy();
    }
  });

  it('the money trail wording never says fake, fraud, rejected by AI or verified authentic', () => {
    for (const key of keys) {
      expect(en[key as keyof typeof en], key).not.toMatch(/\bfake\b|\bfraud\b|rejected by AI|verified authentic/i);
    }
  });
});
