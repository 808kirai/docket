import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { practisingCertificateCurrent, screenRespondent } from './index';

const statuses = ['active', 'inactive', 'unknown'] as const;

describe('T-R15 an inactive register status (v1.2)', () => {
  it('without an answer: inactive is not current, any other status is unchecked', () => {
    expect(practisingCertificateCurrent('inactive', null)).toBe(false);
    expect(practisingCertificateCurrent('active', null)).toBeNull();
    expect(practisingCertificateCurrent('unknown', null)).toBeNull();
  });

  it("the officer's explicit answer takes precedence over every status", () => {
    fc.assert(fc.property(fc.constantFrom(...statuses), fc.boolean(), (status, answer) => {
      expect(practisingCertificateCurrent(status, answer)).toBe(answer);
    }));
  });

  it('an advocate on the Roll stays in scope, with no redirect, whatever the status and answer', () => {
    fc.assert(fc.property(fc.constantFrom(...statuses), fc.option(fc.boolean(), { nil: null }), fc.boolean(), (status, answer, linkedToFirm) => {
      const result = screenRespondent({
        type: 'advocate', onRoll: true, linkedToFirm, practisingCertificateCurrent: practisingCertificateCurrent(status, answer),
      });
      expect(result).toMatchObject({ outcome: 'in_scope', redirectTo: [], requiresOfficerConfirmation: false });
    }));
  });
});
