import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detectDocumentType } from './detect';

const SAMPLES: Record<string, string> = {
  mpesa_statement: 'M-PESA Statement. Transaction ID QWE123. Balance KSh 4,500. Paid out to agent.',
  bank_statement: 'Account Statement. Opening balance 12,000. Debit 500. Credit 9,000. Bank: Demo Bank.',
  sale_agreement: 'Sale Agreement between the Vendor and the Purchaser for the land at Kitengela. Consideration KSh 850,000.',
  title: 'Certificate of Title. Registered proprietor: the owner named below. Land Registry, Kajiado.',
  receipt: 'Receipt No 0042. Paid with thanks. Amount KSh 25,000.',
  authorisation_letter: 'I hereby authorise my cousin to lodge this complaint on my behalf. Signed.',
  letter: 'Dear Sir, Re: the matter we discussed. Yours faithfully, A. Mwangi.',
  id: 'Republic of Kenya. National Identity Card. Serial 1234.',
};

describe('document type from the text', () => {
  it('reads a clear sample of each type with enough confidence to accept it', () => {
    for (const [type, text] of Object.entries(SAMPLES)) {
      const got = detectDocumentType(text);
      expect(got.type, type).toBe(type);
      expect(got.decision, type).toBe('accept');
      expect(got.confidence, type).toBeGreaterThanOrEqual(0.7);
    }
  });

  it('reads Kiswahili words too', () => {
    expect(detectDocumentType('Hati Miliki ya ardhi. Mmiliki aliyesajiliwa: Demo. Land Registry.').type).toBe('title');
    expect(detectDocumentType('Risiti namba 9. Umelipwa kiasi cha KSh 4,000. Amount.').type).toBe('receipt');
  });

  it('asks the person when the text is unclear, and never accepts "other"', () => {
    expect(detectDocumentType('lorem ipsum dolor sit amet')).toMatchObject({ type: 'other', decision: 'ask_user' });
    expect(detectDocumentType('')).toMatchObject({ decision: 'ask_user' });
  });

  it('asks when two types match equally well', () => {
    // matches one pattern of each of two types: a tie, not a reading
    const got = detectDocumentType('Receipt. Dear sir.');
    expect(got.decision).toBe('ask_user');
  });

  it('asks when two types each match 3 of 4 patterns, even though 3 of 4 is above the threshold', () => {
    // mpesa: safaricom, transaction, paid in (3 of 4). bank: account statement, bank, debit (3 of 4).
    // Without the tie reduction this would be accepted as the first type at 0.75.
    const got = detectDocumentType('Safaricom transaction paid in account statement bank debit');
    expect(got.confidence).toBeLessThan(0.7);
    expect(got.decision).toBe('ask_user');
  });

  it('uses the threshold it is given: a lower one accepts a weaker reading', () => {
    const weak = 'M-PESA balance';
    expect(detectDocumentType(weak, 0.7).decision).toBe('ask_user');
    expect(detectDocumentType(weak, 0.25)).toMatchObject({ type: 'mpesa_statement', decision: 'accept' });
  });

  it('property: confidence is between 0 and 1, the same every time, and never accepted below the threshold', () => {
    fc.assert(fc.property(fc.string({ maxLength: 200 }), (text) => {
      const a = detectDocumentType(text);
      expect(a.confidence >= 0 && a.confidence <= 1).toBe(true);
      expect(detectDocumentType(text)).toEqual(a);
      if (a.decision === 'accept') expect(a.confidence).toBeGreaterThanOrEqual(0.7);
    }), { numRuns: 300 });
  });
});
