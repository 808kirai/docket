// The section 53(4)(e) route label follows legal-rules R02 ("advise the complainant to go to court"). Pinned in both
// languages, so a change to the wording fails here and has to be made on purpose.
import { describe, expect, it } from 'vitest';
import en from './en.json';
import sw from './sw.json';

describe('the 53(4)(e) route label', () => {
  it('reads "advise the complainant to go to court" in English', () => {
    expect(en['officer.route.53_4_e']).toBe('Section 53(4)(e): advise the complainant to go to court');
  });

  it('reads the same in Kiswahili, for the user to check', () => {
    expect(sw['officer.route.53_4_e']).toBe('Kifungu 53(4)(e): mshauri mlalamikaji aende mahakamani');
  });
});
