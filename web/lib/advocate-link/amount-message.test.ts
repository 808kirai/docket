// The advocate is told how to write an amount, in both languages, with the example from the review.
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import sw from '../i18n/sw.json';

describe('the amount message', () => {
  it('shows digits with commas, and no spaces, in English and Kiswahili', () => {
    expect(en['respond.error.bad_amount']).toContain('850,000.50');
    expect(en['respond.error.bad_amount']).toContain('Do not use spaces');
    expect(sw['respond.error.bad_amount']).toContain('850,000.50');
    expect(sw['respond.error.bad_amount']).toContain('Usitumie nafasi');
  });
});
