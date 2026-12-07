import { describe, expect, it } from 'vitest';
import { answerFromForm, lineIdsFromField } from './form';
import { LinkError } from './errors';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const fields = (values: Record<string, string>) => (name: string) => values[name] ?? null;

describe('the answer form', () => {
  it('reads each line, with the amount turned into integer cents', () => {
    const answer = answerFromForm(fields({
      [`position_${A}`]: 'admit', [`position_${B}`]: 'admit_part', [`amount_${B}`]: '1,000,000.50', [`reason_${B}`]: 'fees_claimed',
      statement: 'we hold part',
    }), [A, B]);
    expect(answer).toEqual({
      statement: 'we hold part',
      lines: [
        { ledgerLineId: A, position: 'admit' },
        { ledgerLineId: B, position: 'admit_part', admittedCents: 100_000_050, reason: 'fees_claimed' },
      ],
    });
  });

  it('ignores a reason on an admitted line, and a blank reason or statement', () => {
    const answer = answerFromForm(fields({ [`position_${A}`]: 'admit', [`reason_${A}`]: 'other', [`position_${B}`]: 'dispute', [`reason_${B}`]: '', statement: '' }), [A, B]);
    expect(answer).toEqual({ lines: [{ ledgerLineId: A, position: 'admit' }, { ledgerLineId: B, position: 'dispute' }] });
  });

  it('refuses an amount that is not shillings, with bad_amount', () => {
    for (const amount of ['', '12,3.4.5', '-1', 'abc']) {
      expect(() => answerFromForm(fields({ [`position_${A}`]: 'admit_part', [`amount_${A}`]: amount }), [A]), amount).toThrow(new LinkError('bad_amount'));
    }
  });

  it('passes an unknown position through, so the answer check refuses it', () => {
    expect(answerFromForm(fields({ [`position_${A}`]: 'maybe' }), [A])).toEqual({ lines: [{ ledgerLineId: A, position: 'maybe' }] });
  });

  it('reads the list of line ids from the hidden field', () => {
    expect(lineIdsFromField(`${A}, ${B},`)).toEqual([A, B]);
    expect(lineIdsFromField(null)).toEqual([]);
  });
});
