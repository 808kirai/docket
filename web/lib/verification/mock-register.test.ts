import { describe, expect, it } from 'vitest';
import { admissionKey } from './normalize';
import { searchRegister } from './match';
import { MOCK_REGISTER } from './mock-register';

const byNumber = (admissionNo: string) => MOCK_REGISTER.find((e) => e.admissionNo === admissionNo)!;

describe('the mock register', () => {
  it('has 40 people', () => {
    expect(MOCK_REGISTER).toHaveLength(40);
  });

  it('uses admission numbers that can never be real: DEMO/ and four digits, each once, already in the form the database wants', () => {
    const numbers = MOCK_REGISTER.map((e) => e.admissionNo);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const number of numbers) {
      expect(number).toMatch(/^DEMO\/\d{4}$/);
      expect(admissionKey(number)).toBe(number);
    }
  });

  it('has each full name once', () => {
    const names = MOCK_REGISTER.map((e) => e.fullName);
    expect(new Set(names).size).toBe(names.length);
  });

  it('mixes the cases a demo needs: inactive, not checked yet, and not on the Roll', () => {
    const count = (test: (e: (typeof MOCK_REGISTER)[number]) => boolean) => MOCK_REGISTER.filter(test).length;
    expect(count((e) => e.practisingStatus === 'inactive')).toBe(6);
    expect(count((e) => e.practisingStatus === 'unknown' && e.onRoll)).toBe(3);
    const notOnRoll = MOCK_REGISTER.filter((e) => !e.onRoll);
    expect(notOnRoll.map((e) => e.admissionNo)).toEqual(['DEMO/0021', 'DEMO/0022', 'DEMO/0023']);
    expect(notOnRoll.filter((e) => e.firm !== null)).toHaveLength(1); // linked to a firm: R15 keeps it in scope
    for (const e of notOnRoll) expect(e.practisingStatus).toBe('unknown'); // a person off the Roll has no practising status
  });

  it('finds everyone by their own number, as one person', () => {
    for (const e of MOCK_REGISTER) {
      const result = searchRegister(MOCK_REGISTER, { name: e.fullName, admissionNo: e.admissionNo.toLowerCase() });
      expect(result.outcome, e.admissionNo).toBe('single');
      expect(result.matches[0]).toMatchObject({ basis: 'admission_no', nameDiffers: false, entry: e });
    }
  });

  it('finds everyone by their own name, among the candidates', () => {
    for (const e of MOCK_REGISTER) {
      const result = searchRegister(MOCK_REGISTER, { name: e.fullName });
      expect(result.matches.map((m) => m.entry.admissionNo), e.fullName).toContain(e.admissionNo);
    }
  });

  it('has the designed clashes, and no others by full name', () => {
    const clashing = MOCK_REGISTER
      .filter((e) => searchRegister(MOCK_REGISTER, { name: e.fullName }).outcome === 'ambiguous')
      .map((e) => e.admissionNo);
    // 5 and 6 hold the same words in another order; 10's name sits inside 11's.
    expect(clashing).toEqual(['DEMO/0005', 'DEMO/0006', 'DEMO/0010']);
  });

  it('has the clashes a demo uses', () => {
    const clash = (name: string) => searchRegister(MOCK_REGISTER, { name }).matches.map((m) => m.entry.admissionNo);
    expect(clash('J. Otieno')).toEqual(['DEMO/0004', 'DEMO/0003']);
    expect(clash('Wekesa')).toEqual(['DEMO/0007', 'DEMO/0008', 'DEMO/0009']);
    expect(clash('Mary Njeri')).toEqual(['DEMO/0010', 'DEMO/0011']);
    expect(clash('S. Abdalla')).toEqual(['DEMO/0013', 'DEMO/0012']);
    expect(clash('F. Odongo')).toEqual(['DEMO/0036', 'DEMO/0039']);
    expect(clash('Peter Kamau')).toEqual(['DEMO/0006', 'DEMO/0005']);
  });

  it('finds nobody for a name that is not in it', () => {
    expect(searchRegister(MOCK_REGISTER, { name: 'Peter Njuguna Gachanja' }).outcome).toBe('none');
  });

  it('describes the two advocates the seed already has', () => {
    expect(byNumber('DEMO/0001')).toMatchObject({ fullName: 'Wakili Mfano', firm: 'Mfano & Co. Advocates', onRoll: true, practisingStatus: 'active' });
    expect(byNumber('DEMO/0002')).toMatchObject({ fullName: 'Wakili Kielelezo', firm: 'Kielelezo & Co. Advocates', onRoll: true, practisingStatus: 'active' });
  });
});
