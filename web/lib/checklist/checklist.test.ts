import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checklistFor, checklistStatus, requiredBy, type Answers } from './checklist';
import { CHECKLIST_ITEMS } from './items';

const ids = (list: { id: string }[]) => list.map((i) => i.id);

describe('R18: acting for another person needs the authorisation letter', () => {
  it('is required exactly when form 6 is yes', () => {
    fc.assert(fc.property(fc.constantFrom(true, false, null, undefined), (s6) => {
      const required = ids(checklistFor({ s6_on_behalf: s6 } as Answers));
      expect(required.includes('authorisation_letter')).toBe(s6 === true);
    }), { numRuns: 50 });
  });

  it('is never required for a complainant acting for themselves, whatever else is answered', () => {
    fc.assert(fc.property(fc.boolean(), fc.boolean(), fc.boolean(), (s11a, s11e, s11h) => {
      const answers: Answers = { s6_on_behalf: false, s11a_raised_in_writing: s11a, s11e_fee_note_received: s11e, s11h_paid_any_fee: s11h };
      expect(ids(checklistFor(answers))).not.toContain('authorisation_letter');
    }), { numRuns: 100 });
  });

  it('the rule is R18, and nothing else makes the letter required', () => {
    const letter = CHECKLIST_ITEMS.find((i) => i.id === 'authorisation_letter')!;
    expect(letter.condition).toEqual({ kind: 'rule', rule: 'R18' });
    expect(requiredBy(letter.condition, { s11a_raised_in_writing: true, s6_on_behalf: false })).toBe(false);
  });
});

describe('the conditions of each item', () => {
  it('a yes answer asks for its document, a no does not', () => {
    expect(ids(checklistFor({ s11e_fee_note_received: true }))).toContain('fee_note');
    expect(ids(checklistFor({ s11e_fee_note_received: false }))).not.toContain('fee_note');
    expect(ids(checklistFor({}))).not.toContain('fee_note');
  });

  it('court documents are asked when the suit particulars are filled in, and not when blank', () => {
    expect(ids(checklistFor({ s15c_suit_particulars: 'Nairobi HC, 123/2026' }))).toContain('court_documents');
    expect(ids(checklistFor({ s15c_suit_particulars: '   ' }))).not.toContain('court_documents');
  });

  it('the police abstract is asked for a road accident only (app_estate_or_accident false = accident, as the schema stores it)', () => {
    expect(ids(checklistFor({ app_estate_or_accident: false }))).toContain('police_abstract');
    expect(ids(checklistFor({ app_estate_or_accident: true }))).not.toContain('police_abstract');
    expect(ids(checklistFor({}))).not.toContain('police_abstract');
  });

  it('answer_no is true only for an explicit false', () => {
    const cond = { kind: 'answer_no' as const, field: 'x' };
    expect(requiredBy(cond, { x: false })).toBe(true);
    expect(requiredBy(cond, { x: true })).toBe(false);
    expect(requiredBy(cond, { x: null })).toBe(false);
    expect(requiredBy(cond, {})).toBe(false);
  });

  it('the identity document and the two app items are always asked', () => {
    const always = ids(checklistFor({}));
    expect(always).toEqual(expect.arrayContaining(['id_document', 'statement', 'sale_agreement']));
  });
});

describe('present or missing', () => {
  const required = CHECKLIST_ITEMS.filter((i) => ['statement', 'sale_agreement'].includes(i.id));

  it('a sale agreement that is not uploaded is missing', () => {
    const status = checklistStatus(required, [{ type: 'mpesa_statement' }]);
    expect(status.find((s) => s.item.id === 'sale_agreement')!.status).toBe('missing');
    expect(status.find((s) => s.item.id === 'statement')!.status).toBe('present');
  });

  it('a statement counts whether it is an M-Pesa or a bank statement', () => {
    for (const type of ['mpesa_statement', 'bank_statement'] as const) {
      expect(checklistStatus(required, [{ type }]).find((s) => s.item.id === 'statement')!.status).toBe('present');
    }
  });

  it('a document that has not been accepted as a type counts for nothing', () => {
    expect(checklistStatus(required, [{ type: null }]).every((s) => s.status === 'missing')).toBe(true);
  });

  it('one other document marks only the item it is confirmed for, not every item that accepts other', () => {
    const others = CHECKLIST_ITEMS.filter((i) => i.accepts.length === 1 && i.accepts[0] === 'other');
    expect(others.length).toBeGreaterThan(1);
    const one = { type: 'other' as const, item: 'fee_note' };
    const status = checklistStatus(others, [one]);
    expect(status.filter((s) => s.status === 'present').map((s) => s.item.id)).toEqual(['fee_note']);
  });

  it('an other document with no item confirmed satisfies no item', () => {
    const others = CHECKLIST_ITEMS.filter((i) => i.accepts.includes('other'));
    expect(checklistStatus(others, [{ type: 'other' }]).every((s) => s.status === 'missing')).toBe(true);
  });

  it('a confirmed upload does not satisfy an item it was not confirmed for, even when the type fits', () => {
    const letters = CHECKLIST_ITEMS.filter((i) => i.accepts.includes('letter'));
    const status = checklistStatus(letters, [{ type: 'letter', item: 'correspondence' }]);
    expect(status.every((s) => (s.item.id === 'correspondence') === (s.status === 'present'))).toBe(true);
  });
});
