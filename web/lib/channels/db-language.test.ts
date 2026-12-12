// The language a case is shown and messaged in: Sheng is shown in Kiswahili on every channel. A display choice, not a
// legal rule, so it lives here and not in the rules.
import { describe, expect, it } from 'vitest';
import { displayLanguage } from './db';

describe('displayLanguage', () => {
  it('shows Kiswahili as Kiswahili, and English as English', () => {
    expect(displayLanguage('sw')).toBe('sw');
    expect(displayLanguage('en')).toBe('en');
  });

  it('shows Sheng in Kiswahili', () => {
    expect(displayLanguage('sheng')).toBe('sw');
  });

  it('shows any other value in English', () => {
    expect(displayLanguage('')).toBe('en');
    expect(displayLanguage('fr')).toBe('en');
  });
});
