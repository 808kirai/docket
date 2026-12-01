import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOT_ADVOCATE_REDIRECTS } from '../rules/constants';
import type { Actor } from '../rules/types';
import { createManualAdapter, createMockAdapter } from './adapters';
import { choiceRequired, confirmVerification, previewScreening, type Choice, type Respondent } from './confirm';
import { searchRegister } from './match';
import { MOCK_REGISTER } from './mock-register';
import { VerificationError, type Lookup, type RegisterEntry } from './types';

const OFFICER: Actor = { type: 'officer', id: '00000000-0000-4000-8000-000000000003' };
const NOW = () => new Date('2026-12-01T09:00:00Z');
const advocate: Respondent = { type: 'advocate', linkedToFirm: false };
const mock = createMockAdapter({ now: NOW });
const lookup = (name: string, admissionNo?: string) => mock.lookup({ name, ...(admissionNo ? { admissionNo } : {}) });
const codeOf = (work: () => unknown) => {
  try { work(); } catch (error) { return error instanceof VerificationError ? error.code : `other: ${String(error)}`; }
  return 'no error';
};
const confirm = (found: Lookup, choice: Choice | undefined, respondent: Respondent = advocate) =>
  confirmVerification({ lookup: found, choice, officer: OFFICER, respondent, now: NOW });
const PENDING = ['R15_VERIFICATION_PENDING'];

describe('M3: a name clash forces a choice', () => {
  it('two J. Otieno: the lookup is ambiguous, nothing is preselected, and no screening is offered until a choice is made', async () => {
    const found = await lookup('J. Otieno');
    expect(found.outcome).toBe('ambiguous');
    expect(found.matches.map((m) => m.entry.fullName)).toEqual(['Jane Otieno', 'John Otieno']);
    expect(choiceRequired(found)).toBe(true);
    expect(previewScreening(found, advocate).ifConfirmed).toBeNull();
  });

  it('cannot be confirmed without a choice, or with someone who is not a candidate', async () => {
    const found = await lookup('J. Otieno');
    expect(codeOf(() => confirm(found, undefined))).toBe('choice_required');
    expect(codeOf(() => confirm(found, { kind: 'match', admissionNo: 'DEMO/0005' }))).toBe('choice_not_a_candidate');
  });

  it('is confirmed by naming one of the candidates', async () => {
    const found = await lookup('J. Otieno');
    const done = confirm(found, { kind: 'match', admissionNo: 'demo/0004', certificateCurrent: true });
    expect(done.advocate).toMatchObject({ fullName: 'Jane Otieno', admissionNo: 'DEMO/0004', onRoll: true, practisingStatus: 'active', verificationSource: 'mock' });
    expect(done.record.result).toMatchObject({ outcome: 'match', candidateCount: 2, certificateCurrent: true });
    expect(done.screening).toMatchObject({ outcome: 'in_scope', flags: [] });
  });

  it('"None of these" leaves the person unverified: our register missing someone says nothing about the Roll', async () => {
    const found = await lookup('J. Otieno');
    const done = confirm(found, { kind: 'none_of_these' });
    expect(done.advocate).toBeNull();
    expect(done.record.result).toMatchObject({ outcome: 'none_of_these', onRoll: null, candidateCount: 2 });
    expect(done.screening).toMatchObject({ outcome: 'officer_review', redirectTo: [], flags: PENDING, requiresOfficerConfirmation: true });
  });

  it('a number settles a clash between two people with the same words', async () => {
    const found = await lookup('Peter Kamau Mwangi', 'DEMO/0006');
    expect(found.outcome).toBe('single');
    expect(found.matches[0]!.entry.admissionNo).toBe('DEMO/0006');
  });
});

describe('M3: an inactive advocate shows as inactive', () => {
  it('keeps the status through the lookup, the confirmation and the stored rows', async () => {
    const found = await lookup('Fatuma Hassan Omar');
    expect(found.matches[0]!.entry.practisingStatus).toBe('inactive');
    const done = confirm(found, { kind: 'match', admissionNo: 'DEMO/0014' });
    expect(done.advocate!.practisingStatus).toBe('inactive');
    expect(done.record.result.registerStatus).toBe('inactive');
    expect(done.record.rawSnapshot).toMatchObject({ entry: { practisingStatus: 'inactive' } });
  });

  it('is in scope and flagged R15_NO_CURRENT_PC until the officer answers on the certificate: nothing is rejected', async () => {
    const found = await lookup('Fatuma Hassan Omar');
    const choice: Choice = { kind: 'match', admissionNo: 'DEMO/0014' };
    const preview = previewScreening(found, advocate, choice);
    expect(preview.ifConfirmed).toMatchObject({ outcome: 'in_scope', flags: ['R15_NO_CURRENT_PC'], redirectTo: [] });
    expect(confirm(found, choice).screening).toEqual(preview.ifConfirmed);
  });
});

describe('R15: only the officer answers on the practising certificate', () => {
  const answers = [undefined, null, true, false] as const;
  const expectedFlags = (answer: boolean | null | undefined) => answer === true ? [] : answer === false ? ['R15_NO_CURRENT_PC'] : PENDING;

  it('on the Roll: no answer is pending, true is no flag, false is R15_NO_CURRENT_PC', async () => {
    const found = await lookup('Mary Njeri Kimani');
    for (const answer of answers) {
      const done = confirm(found, { kind: 'match', admissionNo: 'DEMO/0011', ...(answer === undefined ? {} : { certificateCurrent: answer }) });
      expect(done.screening, String(answer)).toMatchObject({ outcome: 'in_scope', flags: expectedFlags(answer), requiresOfficerConfirmation: false });
      expect(done.record.result.certificateCurrent).toBe(answer ?? null);
    }
  });

  it('only "inactive" without an answer raises R15_NO_CURRENT_PC: an answer always takes precedence, and other statuses stay pending', async () => {
    const onRoll = MOCK_REGISTER.filter((e) => e.onRoll);
    expect(new Set(onRoll.map((e) => e.practisingStatus))).toEqual(new Set(['active', 'inactive', 'unknown']));
    for (const answer of answers) {
      for (const entry of onRoll) {
        const found = await lookup(entry.fullName, entry.admissionNo);
        const done = confirm(found, { kind: 'match', admissionNo: entry.admissionNo, ...(answer === undefined ? {} : { certificateCurrent: answer }) });
        expect(done.screening.flags, `${entry.admissionNo} ${String(answer)}`).toEqual(
          entry.practisingStatus === 'inactive' && (answer ?? null) === null ? ['R15_NO_CURRENT_PC'] : expectedFlags(answer));
        expect(done.screening).toMatchObject({ outcome: 'in_scope', redirectTo: [] });
        expect(done.record.result.certificateCurrent).toBe(answer ?? null); // the status is never stored as the officer's answer
      }
    }
  });

  it('without an answer, only picking an inactive advocate on the Roll gives R15_NO_CURRENT_PC', async () => {
    for (const entry of MOCK_REGISTER) {
      const found = await lookup(entry.fullName, entry.admissionNo);
      for (const type of ['advocate', 'firm', 'firm_employee'] as const) for (const linkedToFirm of [false, true]) {
        const respondent: Respondent = { type, linkedToFirm };
        const choices: Choice[] = [{ kind: 'match', admissionNo: entry.admissionNo }, { kind: 'none_of_these' }, { kind: 'not_on_roll' }];
        for (const choice of choices) {
          const screening = confirm(found, choice, respondent).screening;
          const flagged = type === 'advocate' && choice.kind === 'match' && entry.onRoll === true && entry.practisingStatus === 'inactive';
          expect(screening.flags.includes('R15_NO_CURRENT_PC'), `${entry.admissionNo} ${type} ${choice.kind}`).toBe(flagged);
          expect(previewScreening(found, respondent, choice).ifConfirmed).toEqual(screening);
        }
      }
    }
  });

  it('the answer counts only for someone on the Roll: it is not stored for anyone else', async () => {
    const off = confirm(await lookup('Joseph Kamande'), { kind: 'match', admissionNo: 'DEMO/0021', certificateCurrent: true });
    expect(off.record.result).toMatchObject({ onRoll: false, certificateCurrent: null });
    expect(off.screening).toMatchObject({ outcome: 'suggest_redirect', flags: ['R15_NOT_ON_ROLL'] });
  });
});

describe('M3: not on the Roll gives the redirect suggestion, only when the officer says so', () => {
  it('finding nobody is only "no match": the case stays unverified, and no redirect is offered by itself', async () => {
    const found = await lookup('Peter Njuguna Gachanja');
    expect(found.outcome).toBe('none');
    const preview = previewScreening(found, advocate);
    expect(preview.current).toMatchObject({ outcome: 'officer_review', flags: PENDING, requiresOfficerConfirmation: true });
    expect(preview.ifConfirmed).toBeNull();
    // "None of these" does not suggest the police either
    expect(previewScreening(found, advocate, { kind: 'none_of_these' }).ifConfirmed)
      .toMatchObject({ outcome: 'officer_review', redirectTo: [], flags: PENDING });
  });

  it('the redirect appears only under "not on the Roll", where the officer says they checked the official Roll', async () => {
    const found = await lookup('Peter Njuguna Gachanja');
    expect(previewScreening(found, advocate, { kind: 'not_on_roll' }).ifConfirmed).toEqual({
      outcome: 'suggest_redirect', redirectTo: [...NOT_ADVOCATE_REDIRECTS], flags: ['R15_NOT_ON_ROLL'], requiresOfficerConfirmation: true,
    });
  });

  it('confirming "not on the Roll" stores the record and returns the redirect suggestion', async () => {
    const found = await lookup('Peter Njuguna Gachanja');
    const done = confirm(found, { kind: 'not_on_roll' });
    expect(done.advocate).toBeNull();
    expect(done.record).toMatchObject({
      adapter: 'mock', officerConfirmed: true, confirmedBy: OFFICER.id, confirmedAt: '2026-12-01T09:00:00.000Z',
      result: { outcome: 'not_on_roll', onRoll: false, certificateCurrent: null, candidateCount: 0 },
    });
    expect(done.screening).toMatchObject({ outcome: 'suggest_redirect', redirectTo: ['National Police Service', 'Law Society of Kenya'], flags: ['R15_NOT_ON_ROLL'] });
    expect(JSON.stringify(done.screening)).not.toMatch(/reject/i);
  });

  it('"none of these" on a lookup that found nobody is a record with no advocate and no redirect', async () => {
    const done = confirm(await lookup('Peter Njuguna Gachanja'), { kind: 'none_of_these' });
    expect(done.advocate).toBeNull();
    expect(done.record.result).toMatchObject({ outcome: 'none_of_these', onRoll: null });
    expect(done.screening.redirectTo).toEqual([]);
  });

  it('a person the register lists as not on the Roll gets the same suggestion', async () => {
    const found = await lookup('Joseph Kamande');
    expect(found.matches[0]!.entry.onRoll).toBe(false);
    const done = confirm(found, { kind: 'match', admissionNo: 'DEMO/0021' });
    expect(done.advocate).toMatchObject({ onRoll: false });
    expect(done.screening).toMatchObject({ outcome: 'suggest_redirect', flags: ['R15_NOT_ON_ROLL'] });
  });

  it('linked to a firm: in scope, with the flag and no redirect (R15, s.53(4))', async () => {
    const done = confirm(await lookup('Wilson Mutua Kioko'), { kind: 'match', admissionNo: 'DEMO/0023' }, { type: 'advocate', linkedToFirm: true });
    expect(done.screening).toMatchObject({ outcome: 'in_scope', redirectTo: [], flags: ['R15_NOT_ON_ROLL'] });
  });

  it('a firm or its employee is in scope with no flags, whatever the officer chooses', async () => {
    const found = await lookup('Peter Njuguna Gachanja');
    for (const type of ['firm', 'firm_employee'] as const) {
      for (const choice of [{ kind: 'not_on_roll' }, { kind: 'none_of_these' }] as const) {
        const done = confirm(found, choice, { type, linkedToFirm: true });
        expect(done.screening, `${type} ${choice.kind}`).toMatchObject({ outcome: 'in_scope', flags: [], requiresOfficerConfirmation: false });
      }
    }
  });
});

describe('G1: only a named officer confirms', () => {
  it('refuses AI, the system, and an officer without an id', async () => {
    const found = await lookup('Peter Njuguna Gachanja');
    const bad: Actor[] = [
      { type: 'ai', id: null }, { type: 'ai', id: 'x' }, { type: 'system', id: null }, { type: 'system', id: 'x' },
      { type: 'officer', id: null }, { type: 'officer', id: '' }, { type: 'officer', id: '   ' },
    ];
    for (const officer of bad) {
      expect(codeOf(() => confirmVerification({ lookup: found, choice: { kind: 'not_on_roll' }, officer, respondent: advocate })), JSON.stringify(officer)).toBe('officer_required');
    }
  });

  it('checks the officer before anything else', async () => {
    const found = await lookup('J. Otieno');
    expect(codeOf(() => confirmVerification({ lookup: found, choice: undefined, officer: { type: 'ai', id: null }, respondent: advocate }))).toBe('officer_required');
  });

  it('records who confirmed, and always marks the record confirmed', async () => {
    const done = confirm(await lookup('Fatuma Hassan Omar'), { kind: 'match', admissionNo: 'DEMO/0014' });
    expect(done.advocate).toMatchObject({ verifiedByOfficerId: OFFICER.id, verifiedAt: '2026-12-01T09:00:00.000Z' });
    expect(done.record).toMatchObject({ officerConfirmed: true, confirmedBy: OFFICER.id });
  });
});

describe('LSK and the Judiciary are checked by hand', () => {
  const manual = createManualAdapter('lsk_manual', { now: NOW });
  const hand = (choice: Choice) => confirm(manualLookup, choice);
  const manualLookup: Lookup = { kind: 'manual', adapter: 'lsk_manual', query: { name: 'Nobody Real' }, links: [], checkedAt: NOW().toISOString() };

  it('the adapter searches nothing: it returns the official link', async () => {
    const found = await manual.lookup({ name: 'Peter Njuguna Gachanja' });
    expect(found).toMatchObject({ kind: 'manual', adapter: 'lsk_manual' });
    expect(found.links.map((l) => l.url)).toEqual(['https://online.lsk.or.ke/']);
    await expect(createManualAdapter('judiciary_manual').lookup({ name: 'Adv.' })).rejects.toMatchObject({ code: 'query_name_required' });
  });

  it('the officer reports what they found, and that is what is stored', () => {
    const done = hand({ kind: 'manual', finding: { fullName: 'Nobody Real', admissionNo: 'demo / 0099', firm: null, onRoll: true, practisingStatus: 'inactive', certificateCurrent: false } });
    expect(done.advocate).toMatchObject({ admissionNo: 'DEMO/0099', verificationSource: 'lsk_manual', practisingStatus: 'inactive', onRoll: true });
    expect(done.record).toMatchObject({ adapter: 'lsk_manual', result: { outcome: 'manual', onRoll: true, registerStatus: 'inactive', certificateCurrent: false } });
    expect(done.screening.flags).toEqual(['R15_NO_CURRENT_PC']); // the officer's answer
  });

  it('an inactive page status without an answer is R15_NO_CURRENT_PC, and an answer of true is no flag', () => {
    const finding = { fullName: 'Nobody Real', admissionNo: 'DEMO/0099', onRoll: true, practisingStatus: 'inactive' } as const;
    expect(hand({ kind: 'manual', finding }).screening.flags).toEqual(['R15_NO_CURRENT_PC']);
    expect(hand({ kind: 'manual', finding: { ...finding, certificateCurrent: null } }).screening.flags).toEqual(['R15_NO_CURRENT_PC']);
    expect(hand({ kind: 'manual', finding: { ...finding, certificateCurrent: true } }).screening.flags).toEqual([]);
  });

  it('someone found on the Roll needs a number, so one advocate is never stored twice', () => {
    for (const admissionNo of [undefined, '', '  ']) {
      expect(codeOf(() => hand({
        kind: 'manual',
        finding: { fullName: 'Nobody Real', ...(admissionNo === undefined ? {} : { admissionNo }), onRoll: true, practisingStatus: 'active' },
      }))).toBe('admission_no_required');
    }
  });

  it('"not on the Roll" and "could not tell" store a record and no advocate row', () => {
    const off = hand({ kind: 'manual', finding: { fullName: 'Nobody Real', onRoll: false, practisingStatus: 'unknown', certificateCurrent: true } });
    expect(off.advocate).toBeNull();
    expect(off.record.result).toMatchObject({ onRoll: false, certificateCurrent: null });
    expect(off.screening).toMatchObject({ outcome: 'suggest_redirect', flags: ['R15_NOT_ON_ROLL'] });
    const unsure = hand({ kind: 'manual', finding: { fullName: 'Nobody Real', onRoll: null, practisingStatus: 'unknown' } });
    expect(unsure.advocate).toBeNull();
    expect(unsure.screening).toMatchObject({ outcome: 'officer_review', flags: PENDING });
  });

  it('a choice from the wrong kind of lookup is refused', async () => {
    const register = await lookup('Joseph Kamande');
    const finding = { fullName: 'x', onRoll: false, practisingStatus: 'unknown' } as const;
    expect(codeOf(() => confirm(register, { kind: 'manual', finding }))).toBe('choice_does_not_fit_lookup');
    for (const choice of [{ kind: 'match', admissionNo: 'DEMO/0021' }, { kind: 'none_of_these' }, { kind: 'not_on_roll' }] as const) {
      expect(codeOf(() => confirm(manualLookup, choice)), choice.kind).toBe('choice_does_not_fit_lookup');
    }
  });
});

describe('no personal data leaks', () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
  afterEach(() => spies.forEach((spy) => spy.mockClear()));

  it('looking up, previewing and confirming write nothing to the console', async () => {
    const found = await lookup('J. Otieno', 'DEMO/0003');
    previewScreening(found, advocate, { kind: 'match', admissionNo: 'DEMO/0003' });
    confirm(found, { kind: 'match', admissionNo: 'DEMO/0003' });
    const none = await lookup('Peter Njuguna Gachanja');
    confirm(none, { kind: 'not_on_roll' });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('an error carries a code only, never a name or number', async () => {
    const found = await lookup('Jane Otieno');
    try {
      confirm(found, { kind: 'match', admissionNo: 'DEMO/0099' });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toBe('choice_not_a_candidate');
      expect(String((error as Error).stack)).not.toMatch(/DEMO\/0099|Otieno/);
    }
  });
});

// ---------- properties ----------

const WORDS = ['john', 'jane', 'otieno', 'wekesa', 'mary', 'njeri', 'kamau', 'mwangi'];
const nameArb = fc.uniqueArray(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 3 }).map((w) => w.join(' '));
const registerArb = fc.array(nameArb, { minLength: 1, maxLength: 10 }).map((names): RegisterEntry[] =>
  names.map((fullName, i) => ({ admissionNo: `T/${i}`, fullName, firm: null, onRoll: true, practisingStatus: 'active' })));
const queryArb = fc.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 2 }).map((w) => w.join(' '));
const lookupFor = (register: RegisterEntry[], name: string) =>
  ({ ...searchRegister(register, { name }), kind: 'register' as const, adapter: 'mock' as const, query: { name }, checkedAt: NOW().toISOString() });

describe('P: choosing', () => {
  it('a clash is never confirmed without a choice, and only a candidate can be matched', () => {
    fc.assert(fc.property(registerArb, queryArb, (register, name) => {
      const found = lookupFor(register, name);
      const attempt = (choice: Choice | undefined) => codeOf(() => confirm(found, choice));
      expect(attempt(undefined)).toBe('choice_required');
      const candidates = found.matches.map((m) => m.entry.admissionNo);
      for (const entry of register) {
        const expected = candidates.includes(entry.admissionNo) ? 'no error' : 'choice_not_a_candidate';
        expect(attempt({ kind: 'match', admissionNo: entry.admissionNo })).toBe(expected);
      }
      expect(attempt({ kind: 'none_of_these' })).toBe('no error'); // always open to the officer
      expect(attempt({ kind: 'not_on_roll' })).toBe('no error');
      expect(choiceRequired(found)).toBe(found.matches.length > 1);
    }), { numRuns: 200 });
  });

  it('"none of these" never suggests a redirect, and "not on the Roll" always does for an advocate not linked to a firm', () => {
    fc.assert(fc.property(registerArb, queryArb, (register, name) => {
      const found = lookupFor(register, name);
      expect(confirm(found, { kind: 'none_of_these' }).screening).toMatchObject({ outcome: 'officer_review', redirectTo: [] });
      expect(confirm(found, { kind: 'not_on_roll' }).screening).toMatchObject({ outcome: 'suggest_redirect', flags: ['R15_NOT_ON_ROLL'] });
    }), { numRuns: 100 });
  });

  it('what is stored always carries the named officer and the confirmed flag', () => {
    fc.assert(fc.property(registerArb, queryArb, fc.uuid(), fc.constantFrom('match', 'none_of_these', 'not_on_roll'), (register, name, officerId, kind) => {
      const found = lookupFor(register, name);
      const choice: Choice = kind === 'match' && found.matches.length > 0
        ? { kind: 'match', admissionNo: found.matches[0]!.entry.admissionNo } : { kind: kind === 'match' ? 'none_of_these' : kind };
      const done = confirmVerification({ lookup: found, choice, officer: { type: 'officer', id: officerId }, respondent: advocate });
      expect(done.record).toMatchObject({ officerConfirmed: true, confirmedBy: officerId });
      if (done.advocate) expect(done.advocate.verifiedByOfficerId).toBe(officerId);
    }), { numRuns: 200 });
  });
});

describe('the register is what the adapter searches', () => {
  it('createMockAdapter() uses MOCK_REGISTER unless told otherwise', async () => {
    expect((await mock.lookup({ name: 'Joseph Kamande' })).matches[0]!.entry).toEqual(MOCK_REGISTER.find((e) => e.admissionNo === 'DEMO/0021'));
    const custom = createMockAdapter({ register: [], now: NOW });
    expect((await custom.lookup({ name: 'Joseph Kamande' })).outcome).toBe('none');
  });
});
