import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { admissionKey, nameFits, nameTokens } from './normalize';
import { searchRegister } from './match';
import type { RegisterEntry } from './types';
import { VerificationError } from './types';

const entry = (admissionNo: string, fullName: string, extra: Partial<RegisterEntry> = {}): RegisterEntry => ({
  admissionNo, fullName, firm: null, onRoll: true, practisingStatus: 'active', ...extra,
});
const numbers = (matches: { entry: RegisterEntry }[]) => matches.map((m) => m.entry.admissionNo);

describe('nameTokens', () => {
  it('ignores case, accents, punctuation and titles', () => {
    expect(nameTokens('Otieno, J.')).toEqual(['otieno', 'j']);
    expect(nameTokens('  Adv.  Jos\u00e9   O\'Brien-Ng\u2019ang\u2019a ')).toEqual(['jose', 'o', 'brien', 'ng', 'ang', 'a']);
    expect(nameTokens('Wakili Mfano')).toEqual(['mfano']);
    expect(nameTokens('Advocate')).toEqual([]);
  });
});

describe('nameFits', () => {
  it('a word fits an equal word, or its initial', () => {
    expect(nameFits(['j', 'otieno'], ['john', 'otieno'])).toBe(true);
    expect(nameFits(['jo', 'otieno'], ['john', 'otieno'])).toBe(false); // two letters is not an initial
    expect(nameFits(['otieno'], ['john', 'otieno', 'ouma'])).toBe(true); // extra words in the entry are fine
  });
  it('uses each word of the entry once', () => {
    expect(nameFits(['otieno', 'otieno'], ['john', 'otieno'])).toBe(false);
    expect(nameFits(['j', 'jane'], ['john', 'jane'])).toBe(true); // j takes john, jane takes jane
    expect(nameFits(['j', 'john'], ['john', 'jane'])).toBe(true); // j must take jane, not john: it backtracks
  });
  it('never fits an empty query', () => {
    expect(nameFits([], ['john'])).toBe(false);
  });
});

describe('admissionKey', () => {
  it('writes a number one way: no spaces, ASCII letters in capitals', () => {
    expect(admissionKey('demo / 0001')).toBe('DEMO/0001');
    expect(admissionKey('\u00a0DEMO/0001\ufeff')).toBe('DEMO/0001');
  });
  it('leaves other characters alone, so it does not depend on the locale', () => {
    expect(admissionKey('\u00e9/\u00df-1')).toBe('\u00e9/\u00df-1');
  });
  it('P: is idempotent and has no whitespace', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary' }), (raw) => {
      const key = admissionKey(raw);
      expect(admissionKey(key)).toBe(key);
      expect(key).not.toMatch(/\s|\ufeff/);
    }), { numRuns: 300 });
  });
});

describe('searchRegister', () => {
  const register = [
    entry('T/1', 'John Otieno'), entry('T/2', 'Jane Otieno'), entry('T/3', 'Achieng Wekesa'),
    entry('T/4', 'Peter Mwangi Kamau'), entry('T/5', 'Peter Kamau Mwangi'),
  ];

  it('two J. Otieno are a clash: both are returned and the outcome is ambiguous', () => {
    const result = searchRegister(register, { name: 'J. Otieno' });
    expect(result.outcome).toBe('ambiguous');
    expect(numbers(result.matches)).toEqual(['T/2', 'T/1']); // by name: Jane, John
  });

  it('one person fitting is a single match, still only a candidate', () => {
    const result = searchRegister(register, { name: 'Wekesa, Achieng' });
    expect(result.outcome).toBe('single');
    expect(result.matches[0]).toMatchObject({ basis: 'name', nameDiffers: false, admissionNoDiffers: false });
  });

  it('nobody fitting is none, never an error', () => {
    expect(searchRegister(register, { name: 'Kamande' })).toEqual({ matches: [], outcome: 'none' });
  });

  it('the same words in another order are still a clash; only the number tells them apart', () => {
    expect(searchRegister(register, { name: 'Peter Kamau Mwangi' }).outcome).toBe('ambiguous');
    const byNumber = searchRegister(register, { name: 'Peter Kamau Mwangi', admissionNo: 't/5' });
    expect(byNumber.outcome).toBe('single');
    expect(numbers(byNumber.matches)).toEqual(['T/5']);
    expect(byNumber.matches[0]).toMatchObject({ basis: 'admission_no', nameDiffers: false });
  });

  it('a number that belongs to someone whose name does not fit is returned and said so', () => {
    const result = searchRegister(register, { name: 'Achieng Wekesa', admissionNo: 'T/1' });
    expect(result.outcome).toBe('single');
    expect(numbers(result.matches)).toEqual(['T/1']);
    expect(result.matches[0]!.nameDiffers).toBe(true);
  });

  it('a number nobody has falls back to the name, and says the number is not theirs', () => {
    const result = searchRegister(register, { name: 'Achieng Wekesa', admissionNo: 'T/99' });
    expect(numbers(result.matches)).toEqual(['T/3']);
    expect(result.matches[0]!.admissionNoDiffers).toBe(true);
    const clean = searchRegister(register, { name: 'Achieng Wekesa' });
    expect(clean.matches[0]!.admissionNoDiffers).toBe(false);
  });

  it('a blank number is the same as none', () => {
    expect(searchRegister(register, { name: 'Achieng Wekesa', admissionNo: '  ' }).matches[0]!.admissionNoDiffers).toBe(false);
  });

  it('refuses a query with no name in it, so "nobody found" never means "nothing was asked"', () => {
    for (const name of ['', '   ', 'Advocate', 'Adv. Mr.', '!!!']) {
      expect(() => searchRegister(register, { name })).toThrow(VerificationError);
    }
    expect(() => searchRegister(register, { name: '' , admissionNo: 'T/1' })).toThrow(VerificationError);
  });
});

// ---------- properties ----------

const WORDS = ['john', 'jane', 'otieno', 'wekesa', 'achieng', 'mary', 'njeri', 'kamau', 'mwangi', 'salim', 'abdalla', 'juma', 'faith', 'odongo'];
const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const word = fc.constantFrom(...WORDS);
const fullName = fc.uniqueArray(word, { minLength: 1, maxLength: 3 }).map((words) => words.map(cap).join(' '));
const registerArb = fc.array(fullName, { maxLength: 12 }).map((names) =>
  names.map((name, i) => entry(`T/${String(i).padStart(3, '0')}`, name)));
const queryWords = fc.array(fc.oneof(word, word.map((w) => w.charAt(0))), { minLength: 1, maxLength: 3 });

/** An independent way to say "fits": try every way to pick distinct entry words, in every order. */
const permutations = <T,>(items: readonly T[], size: number): T[][] =>
  size === 0 ? [[]] : items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)], size - 1).map((rest) => [item, ...rest]));
const oracleFits = (query: string[], words: string[]) => permutations(words, query.length)
  .some((pick) => query.every((q, i) => q === pick[i] || (q.length === 1 && pick[i]!.startsWith(q))));

describe('P: matching', () => {
  it('returns exactly the entries that fit, and says single or ambiguous by how many', () => {
    fc.assert(fc.property(registerArb, queryWords, (register, words) => {
      const result = searchRegister(register, { name: words.join(' ') });
      const expected = register.filter((e) => oracleFits(words, nameTokens(e.fullName))).map((e) => e.admissionNo).sort();
      expect(numbers(result.matches).slice().sort()).toEqual(expected);
      expect(result.outcome).toBe(expected.length === 0 ? 'none' : expected.length === 1 ? 'single' : 'ambiguous');
    }), { numRuns: 300 });
  });

  it('never says single while two entries fit', () => {
    fc.assert(fc.property(registerArb, queryWords, (register, words) => {
      const result = searchRegister(register, { name: words.join(' ') });
      if (result.outcome === 'single') expect(result.matches).toHaveLength(1);
    }), { numRuns: 300 });
  });

  it('does not care about case, accents, punctuation, spacing, word order or a title', () => {
    fc.assert(fc.property(registerArb, queryWords, fc.shuffledSubarray([0, 1, 2], { minLength: 3, maxLength: 3 }), (register, words, order) => {
      const plain = searchRegister(register, { name: words.join(' ') });
      const shuffled = order.filter((i) => i < words.length).map((i) => words[i]!);
      const messy = ['Adv.', ...shuffled.map((w) => ` ${w.toUpperCase().replace('E', '\u00c9')}, `)].join('  ');
      const other = searchRegister(register, { name: messy });
      expect(numbers(other.matches)).toEqual(numbers(plain.matches));
      expect(other.outcome).toBe(plain.outcome);
    }), { numRuns: 300 });
  });

  it('a typed admission number finds that entry and nobody else, however it is written', () => {
    fc.assert(fc.property(registerArb.filter((r) => r.length > 0), fc.nat(), fc.constantFrom('t', 'T'), queryWords, (register, pick, letter, words) => {
      const target = register[pick % register.length]!;
      const typed = ` ${letter}${target.admissionNo.slice(1).replace('/', ' / ')} `;
      const result = searchRegister(register, { name: words.join(' '), admissionNo: typed });
      expect(numbers(result.matches)).toEqual([target.admissionNo]);
      expect(result.outcome).toBe('single');
      expect(result.matches[0]!.basis).toBe('admission_no');
      expect(result.matches[0]!.nameDiffers).toBe(!oracleFits(words, nameTokens(target.fullName)));
    }), { numRuns: 300 });
  });

  it('never returns the same person twice', () => {
    fc.assert(fc.property(registerArb, queryWords, (register, words) => {
      const list = numbers(searchRegister(register, { name: words.join(' ') }).matches);
      expect(new Set(list).size).toBe(list.length);
    }), { numRuns: 200 });
  });
});
