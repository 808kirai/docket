// PII redaction. Every LLM call goes through this first (CLAUDE.md, plan.md "Prompt rules" 1).
//
// What it does, in Python terms: redact(text) is a function that returns (new_text, mapping).
// new_text has each name, ID number, phone number, KRA PIN, account number and e-mail address
// replaced by a placeholder such as [COMPLAINANT_1] or [PHONE_2]; mapping is a dict from
// placeholder to the original text. restore(text, mapping) puts the originals back, using
// str.replace. The mapping lives in memory for one call. It is never stored, logged or sent.
//
// How it finds things: plain code, no model, no network.
//   * Before looking, the text is "folded": zero-width characters are dropped and other-script
//     digits and full-width letters become plain ones, so 0712 with a hidden character, or the
//     digits written in Arabic-Indic numerals, cannot slip past. Positions are mapped back, so the
//     output is cut from the ORIGINAL text.
//   * Patterns find e-mail, KRA PIN, phone numbers (0712, +254, 254, spaces, dashes, masked
//     2547***123), ID numbers (7-8 digits, or any digits after "ID" / "kitambulisho" /
//     "passport"), and account numbers (9-16 digits, or digits after "account" / "a/c" /
//     "akaunti").
//   * Names are found in layers: names the caller says belong to the parties (the most reliable),
//     a title or phrase before the name (Mr, Bi., Wakili, "naitwa ..."), a list of common names,
//     and runs of capitalised words. A lone unknown name with no clue around it can be missed:
//     that is the known limit of doing this with code, and eval/data/redaction.jsonl measures it.
//   * Text that already looks like a placeholder is defused first, so a document cannot plant
//     "[PERSON_1]" and have the restore step swap in a real name.
//
// Redaction rules are code and tests. The AI never decides what is redacted (CLAUDE.md).

import {
  AMBIGUOUS_NAMES,
  HONORIFICS,
  NAME_PARTICLES,
  NAME_PHRASES,
  NAMES,
  PERSON_CUES,
  NOT_NAMES,
  plain,
  LOWER_NOT_NAMES,
  POST_NAME_CUES,
  PRE_NAME_CUES,
  STRONG_NAME_PHRASES,
} from "./redact-data";

export type PartyRole = "COMPLAINANT" | "ADVOCATE" | "RESPONDENT";
export type TokenKind = PartyRole | "PERSON" | "PHONE" | "ID" | "KRA_PIN" | "ACCOUNT" | "EMAIL";

/** A person the caller already knows about (from the Help Form or the register). Every part of
 *  every name given here is redacted wherever it appears, in any case, as initials too. */
export interface Party {
  role: PartyRole;
  names: readonly string[];
}
export interface RedactOptions {
  parties?: readonly Party[];
}
/** placeholder -> original text. Never stored, logged or sent anywhere. */
export type TokenMap = ReadonlyMap<string, string>;
export interface Redacted {
  text: string;
  map: TokenMap;
}

// A placeholder: [PERSON_3]. Built with RegExp() because the pattern is shared and global.
const KINDS = "COMPLAINANT|ADVOCATE|RESPONDENT|PERSON|PHONE|ID|KRA_PIN|ACCOUNT|EMAIL";
const tokenPattern = () => new RegExp(`\\[(?:${KINDS})_\\d+\\]`, "g");

// ---- folding ---------------------------------------------------------------------------------

interface Folded {
  text: string;
  /** For each character of `text`, where it started and ended in the original. */
  from: number[];
  to: number[];
}

const FORMAT_CHAR = new RegExp("\\p{Cf}", "u");
const DECIMAL = new RegExp("\\p{Nd}", "u");

function digitValue(ch: string): number {
  // Decimal digits sit in runs of ten starting at zero, in every script.
  let start = ch.codePointAt(0)!;
  const cp = start;
  while (start > 0 && DECIMAL.test(String.fromCodePoint(start - 1)) && cp - start < 9) start--;
  return (cp - start) % 10;
}

function fold(original: string): Folded {
  let text = "";
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;
  for (const ch of original) {
    const end = at + ch.length;
    let out: string;
    if (FORMAT_CHAR.test(ch)) out = "";
    else if (ch.length === 1 && ch.charCodeAt(0) < 128) out = ch;
    else if (DECIMAL.test(ch)) out = String(digitValue(ch));
    else out = ch.normalize("NFKC");
    for (let k = 0; k < out.length; k++) {
      from.push(at);
      to.push(end);
    }
    text += out;
    at = end;
  }
  return { text, from, to };
}

// ---- spans -----------------------------------------------------------------------------------

interface Span {
  start: number; // in the folded text
  end: number;
  kind: TokenKind;
  key: string; // two spans with the same kind and key get the same placeholder
  priority: number; // when spans overlap, the higher one wins
  partyNo?: number; // for a known party: its number within its role, from 1
  canonical?: string; // for a known party: the name to put back, as the caller wrote it
}

const PRIORITY = {
  party: 100,
  email: 90,
  pin: 85,
  phone: 80,
  idKeyword: 75,
  accountKeyword: 74,
  account: 70,
  id: 60,
  nameTrigger: 50,
  nameList: 45,
  nameRun: 40,
} as const;

function* matches(pattern: RegExp, text: string): Generator<RegExpExecArray> {
  pattern.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    if (m[0] === "") pattern.lastIndex++;
    else yield m;
  }
}

const NOT_DIGIT_BEFORE = "(?<![\\d])";
const NOT_DIGIT_AFTER = "(?![\\d])";
const NOT_ALNUM_BEFORE = "(?<![\\p{L}\\p{N}])";
const NOT_ALNUM_AFTER = "(?![\\p{L}\\p{N}])";
const SEP = "[\\s.\\-]?";

// The local part and the domain are bounded (64 and 255 characters, the limits of an address), so
// a long run of letters with no "@" costs a fixed amount per character, not the rest of the text.
// A longer local part is still redacted whole: detectPatterns extends the match to the left.
const EMAIL = new RegExp("[\\p{L}\\p{N}._%+\\-]{1,64}@[\\p{L}\\p{N}.\\-]{1,255}\\.\\p{L}{2,}", "gu");
const EMAIL_LOCAL_CHAR = new RegExp("[\\p{L}\\p{N}._%+\\-]", "u");
const KRA_PIN = new RegExp(`${NOT_ALNUM_BEFORE}[A-Za-z]\\d{9}[A-Za-z]${NOT_ALNUM_AFTER}`, "gu");
// The same PIN written in groups: A 123 456 789 B, A-123-456-789-B, A.123.456.789.B.
const KRA_PIN_SPACED = new RegExp(
  `${NOT_ALNUM_BEFORE}[A-Za-z][\\s.\\-]\\d{3}[\\s.\\-]\\d{3}[\\s.\\-]\\d{3}[\\s.\\-]?[A-Za-z]${NOT_ALNUM_AFTER}`,
  "gu",
);

// Kenyan mobile: 0712 345 678, 0712-345-678, +254 712 345 678, (+254) 712345678, 254712345678.
const PHONE_KE = new RegExp(
  `${NOT_DIGIT_BEFORE}(?:\\(?\\+?\\s?254\\)?|0)${SEP}[17](?:${SEP}\\d){8}${NOT_DIGIT_AFTER}`,
  "g",
);
// Masked, as M-Pesa prints them: 2547***123, 2547XXXXX001, 0712***678.
const PHONE_MASKED = new RegExp(
  `${NOT_DIGIT_BEFORE}(?:\\+?254|0)[17][\\dxX*]{0,4}[xX*]{2,}[\\dxX*]{0,4}${NOT_DIGIT_AFTER}`,
  "g",
);
// Any other country code written with a plus: +255 754 123 456, +256 772 123456.
const PHONE_INTL = new RegExp(
  `${NOT_DIGIT_BEFORE}\\+(?!\\s?254)\\d{1,3}${SEP}\\(?\\d{1,4}\\)?(?:${SEP}\\d{2,4}){2,3}${NOT_DIGIT_AFTER}`,
  "g",
);
// The code in brackets: (0712) 345 678, (0712)345678, (020) 222 2222.
const PHONE_BRACKET = new RegExp(
  `${NOT_DIGIT_BEFORE}\\(0[17]\\d{2}\\)${SEP}\\d{3}${SEP}\\d{3}${NOT_DIGIT_AFTER}`,
  "g",
);
const PHONE_BRACKET_LANDLINE = new RegExp(
  `${NOT_DIGIT_BEFORE}\\(0[2-6]\\d\\)${SEP}\\d{3}${SEP}\\d{3,4}${NOT_DIGIT_AFTER}`,
  "g",
);
// A Nairobi-style landline, and a mobile written without its leading 0 but with spaces.
const PHONE_LANDLINE = new RegExp(`${NOT_DIGIT_BEFORE}0[2-6]\\d${SEP}\\d{3}${SEP}\\d{3,4}${NOT_DIGIT_AFTER}`, "g");
const PHONE_NO_ZERO = new RegExp(`${NOT_DIGIT_BEFORE}[17]\\d{2}[\\s.\\-]\\d{3}[\\s.\\-]\\d{3}${NOT_DIGIT_AFTER}`, "g");
// A mobile number in short spaced groups, often cut short when typed: 07 99 938, 07 12 34 567,
// 071 23 456. It starts 07 or 01 and ends in a group of three, so "07 12 2026" (a date) is not one.
// detectPatterns also checks it has 7 to 10 digits and no currency before it.
const PHONE_SHORT_SPACED = new RegExp("(?<![\\d.,/:\\-])0[17]\\d{0,2}(?: \\d{2,3}){0,2} \\d{3}(?![\\d/:\\-]|[.,]\\d)", "g");

// "ID 12345678", "ID number: 12345678", "kitambulisho namba 12345678", "passport A1234567".
const ID_WORDS =
  "(?:national\\s+id|id\\s+card|i\\.d\\.?|id|kitambulisho|passport|pasipoti|huduma\\s+(?:no|number|namba))";
const FILLER =
  "(?:[\\s:#.\\-]*(?:no|number|namba|nambari|num|ni|is|ya|yangu|yake|wake|my|his|her|card|kadi|ya\\s+taifa)\\b\\.?){0,3}";
const KEYWORD_ID = new RegExp(
  `${NOT_ALNUM_BEFORE}${ID_WORDS}${FILLER}[\\s:#.\\-]*([A-Za-z]{0,2} ?\\d(?:[ .\\-]?\\d){4,9}[A-Za-z]?)${NOT_ALNUM_AFTER}`,
  "giu",
);
const BARE_ID = new RegExp("(?<![\\d.,])\\d{7,8}(?!\\d)(?!\\.\\d)(?!,\\d)", "g");
// The same ID written with spaces: 12 345 678, 1 234 567. Two groups ("12 345", "2023 2024") are
// never taken for one: dates, years and plot numbers look like that.
const BARE_ID_SPACED = new RegExp("(?<![\\d.,])\\d{1,2} \\d{3} \\d{3}(?!\\d)(?! \\d)(?!\\.\\d)(?!,\\d)", "g");
const BARE_ID_SPACED_3_5 = new RegExp("(?<![\\d.,])\\d{3} \\d{5}(?!\\d)(?!\\.\\d)(?!,\\d)", "g");
// Two groups with one space, 3+4 or 4+4 digits, and no ID word: 1234 5678, 123 4567. Such a pair can
// also be a date or a time, so looksLikeDateOrTime is checked first. Slashes, colons and dashes next to
// it mark a file reference or a code, so it is not taken.
const BARE_ID_SPLIT = new RegExp("(?<![\\d.,/:\\-])(\\d{3}|\\d{4}) (\\d{4})(?![\\d/:\\-]|[.,]\\d)", "g");

const hhmm = (group: string): boolean => Number(group.slice(0, 2)) <= 23 && Number(group.slice(2)) <= 59;

/** "2025 1203" (a year and a month-day) and "1200 1300" or "123 1030" (times) are not IDs. */
function looksLikeDateOrTime(first: string, second: string): boolean {
  if (first.length === 4 && /^(19|20)\d\d$/.test(first)) {
    const month = Number(second.slice(0, 2));
    const day = Number(second.slice(2));
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return true;
  }
  if (first.length === 4 && hhmm(first) && hhmm(second)) return true;
  if (first.length === 3 && hhmm(second)) return true;
  return false;
}

// "account 0123456789", "a/c no. 01-234-567-890", "akaunti namba 1234567890". Not "acc": ACC is the
// Commission's own name and prefix (ACC/2026/000123), so it is not a sign of an account number.
const ACCOUNT_WORDS = "(?:account|acct|a\\/c|akaunti)";
const KEYWORD_ACCOUNT = new RegExp(
  `${NOT_ALNUM_BEFORE}${ACCOUNT_WORDS}${FILLER}[\\s:#.\\-]*(\\d(?:[\\s\\-]?\\d){7,17})${NOT_DIGIT_AFTER}`,
  "giu",
);
const BARE_ACCOUNT = new RegExp("(?<![\\d.,])\\d{9,16}(?!\\d)(?!\\.\\d)", "g");
// Grouped with one separator, 4-4 then 2 to 5 digits: 4300 4705 99124, 1234-5678-90, 1234.5678.901.
// The same separator both times, so a date or an amount with mixed separators is not taken for one.
const BARE_ACCOUNT_SPACED = new RegExp("(?<![\\d.,])\\d{4}([\\s.\\-])\\d{4}\\1\\d{2,5}(?!\\d)(?!\\.\\d)(?!,\\d)", "g");

const CURRENCY_BEFORE = /(?:kes|ksh|ksh\.|sh|shs|tsh|ugx|usd|\$|€|£)\.?\s*$/i;
const CURRENCY_AFTER = /^(?:\/=|\s*(?:shillings|shilingi|kes|ksh|bob)\b)/i;

function phoneKey(raw: string): string {
  if (/[xX*]/.test(raw)) return raw.replace(/[\s.\-()+]/g, "").toUpperCase();
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `254${digits.slice(1)}`;
  else if (digits.length === 9) digits = `254${digits}`.slice(0, 12);
  return digits;
}

function detectPatterns(text: string, spans: Span[]): void {
  const add = (start: number, end: number, kind: TokenKind, key: string, priority: number) =>
    spans.push({ start, end, kind, key, priority });

  for (const m of matches(EMAIL, text)) {
    // A local part past 64 characters is not a valid address, but it is still someone's: take the
    // rest of it too, so no part of it is left beside the placeholder.
    let start = m.index;
    while (start > 0 && EMAIL_LOCAL_CHAR.test(text[start - 1])) start--;
    add(start, m.index + m[0].length, "EMAIL", text.slice(start, m.index + m[0].length).toLowerCase(), PRIORITY.email);
  }
  for (const m of matches(KRA_PIN, text)) {
    add(m.index, m.index + m[0].length, "KRA_PIN", m[0].toUpperCase(), PRIORITY.pin);
  }
  for (const m of matches(KRA_PIN_SPACED, text)) {
    add(m.index, m.index + m[0].length, "KRA_PIN", m[0].replace(/[\s.\-]/g, "").toUpperCase(), PRIORITY.pin);
  }
  const phonePatterns = [
    PHONE_KE,
    PHONE_BRACKET,
    PHONE_BRACKET_LANDLINE,
    PHONE_MASKED,
    PHONE_INTL,
    PHONE_LANDLINE,
    PHONE_NO_ZERO,
  ];
  for (const pattern of phonePatterns) {
    for (const m of matches(pattern, text)) {
      add(m.index, m.index + m[0].length, "PHONE", phoneKey(m[0]), PRIORITY.phone);
    }
  }
  for (const m of matches(PHONE_SHORT_SPACED, text)) {
    const digits = m[0].replace(/\D/g, "").length;
    if (digits < 7 || digits > 10) continue;
    if (CURRENCY_BEFORE.test(text.slice(Math.max(0, m.index - 8), m.index))) continue;
    add(m.index, m.index + m[0].length, "PHONE", phoneKey(m[0]), PRIORITY.phone);
  }
  for (const m of matches(KEYWORD_ID, text)) {
    const start = m.index + m[0].length - m[1].length;
    add(start, start + m[1].length, "ID", m[1].toUpperCase(), PRIORITY.idKeyword);
  }
  for (const m of matches(KEYWORD_ACCOUNT, text)) {
    const start = m.index + m[0].length - m[1].length;
    add(start, start + m[1].length, "ACCOUNT", m[1].replace(/\D/g, ""), PRIORITY.accountKeyword);
  }
  for (const m of matches(BARE_ACCOUNT, text)) {
    add(m.index, m.index + m[0].length, "ACCOUNT", m[0], PRIORITY.account);
  }
  for (const m of matches(BARE_ACCOUNT_SPACED, text)) {
    add(m.index, m.index + m[0].length, "ACCOUNT", m[0].replace(/\D/g, ""), PRIORITY.account);
  }
  for (const pattern of [BARE_ID, BARE_ID_SPACED, BARE_ID_SPACED_3_5]) {
    for (const m of matches(pattern, text)) {
      // 7-8 digits are an ID unless they are an amount: "KSh 1500000" or "1500000/=".
      const before = text.slice(Math.max(0, m.index - 8), m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
      if (CURRENCY_BEFORE.test(before) || CURRENCY_AFTER.test(after)) continue;
      add(m.index, m.index + m[0].length, "ID", m[0].replace(/\D/g, ""), PRIORITY.id);
    }
  }
  for (const m of matches(BARE_ID_SPLIT, text)) {
    if (looksLikeDateOrTime(m[1], m[2])) continue;
    const before = text.slice(Math.max(0, m.index - 8), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
    if (CURRENCY_BEFORE.test(before) || CURRENCY_AFTER.test(after)) continue;
    add(m.index, m.index + m[0].length, "ID", m[0].replace(/\D/g, ""), PRIORITY.id);
  }
}

// ---- names -----------------------------------------------------------------------------------

const PLAIN_OF = new WeakMap<Word, string>();
/** plain(w.base), computed once per word: the lookups repeat it many times on a long text. */
function plainOf(w: Word): string {
  let p = PLAIN_OF.get(w);
  if (p === undefined) {
    p = plain(w.base);
    PLAIN_OF.set(w, p);
  }
  return p;
}

interface Word {
  text: string; // as written, possessive included
  base: string; // without a trailing 's
  start: number;
  end: number; // of `base`
}

const WORD = new RegExp("\\p{L}[\\p{L}'’]*", "gu");
const UPPER = new RegExp("^\\p{Lu}", "u");
const LETTER = new RegExp("\\p{L}", "u");

function wordsOf(text: string): Word[] {
  const out: Word[] = [];
  for (const m of matches(WORD, text)) {
    const base = m[0].replace(/['’]s$/i, "").replace(/['’]$/, "");
    out.push({ text: m[0], base, start: m.index, end: m.index + base.length });
  }
  return out;
}

/** The forms of a word to look up: "Kamauni" is also "Kamau" (the -ni ending). */
function forms(word: Word): string[] {
  const lower = plainOf(word);
  return lower.endsWith("ni") && lower.length > 4 ? [lower, lower.slice(0, -2)] : [lower];
}

const isCapital = (w: Word) => UPPER.test(w.base);
const isAllCaps = (w: Word) => w.base.length >= 3 && w.base === w.base.toUpperCase() && LETTER.test(w.base);
const isInitial = (w: Word) => w.base.length === 1 && UPPER.test(w.base);
const inStoplist = (w: Word) => forms(w).some((f) => NOT_NAMES.has(f));
// A title ("Mr", "Bi", "Wakili") is not part of a name: the name starts after it.
const isTitle = (w: Word) => HONORIFICS.has(plainOf(w));
const isNameLike = (w: Word) => isCapital(w) && w.base.length >= 2 && !inStoplist(w) && !isTitle(w);

/** Do these two words touch, with nothing between them but spaces, a hyphen, or the dot of an
 *  initial? Then they can be parts of one name. */
function adjacent(text: string, a: Word, b: Word): boolean {
  const gap = text.slice(a.end + (a.text.length - a.base.length), b.start);
  return /^[ \t]+$/.test(gap) || (isInitial(a) && /^\.[ \t]*$/.test(gap)) || gap === "-";
}

function atSentenceStart(text: string, w: Word): boolean {
  // Only a full stop, question mark, exclamation mark or new line starts a sentence. A colon does
  // not: "Customer Name: ASHA WAMBUI" has a name after it.
  return new RegExp("(?:^|[.!?\\n])[\\s\"'“‘(\\[]*$").test(text.slice(Math.max(0, w.start - 24), w.start));
}

/** Words i..j (inclusive) as one span. */
function spanOf(words: Word[], i: number, j: number, partial: Omit<Span, "start" | "end">): Span {
  return { ...partial, start: words[i].start, end: words[j].end };
}

const personKey = (words: Word[], i: number, j: number) =>
  words
    .slice(i, j + 1)
    .map((w) => w.base.toLowerCase())
    .join(" ");

/** The parts of a name the caller gave, written the way the text is looked up: folded (so a
 *  decomposed accent, a zero-width character or a full-width letter match), then lower case, no
 *  accents, straight apostrophes. A part of one letter is not a name; of two it is a short one. */
function partsOfName(name: string): string[] {
  return plain(fold(name).text)
    .split(/[^\p{L}']+/u)
    .map((part) => part.replace(/^'+|'+$/g, ""))
    .filter((part) => part.length >= 2);
}

function detectParties(text: string, words: Word[], parties: readonly Party[], spans: Span[]): void {
  const roleCount: Record<string, number> = {};
  const owners = new Map<string, { role: PartyRole; no: number; canonical: string }>();
  // Each part of a name lists ALL the people it belongs to: two people can share a surname.
  const partOf = new Map<string, { ids: string[]; short: boolean }>();
  for (const party of parties) {
    const no = (roleCount[party.role] = (roleCount[party.role] ?? 0) + 1);
    const id = `${party.role}:${no}`;
    owners.set(id, { role: party.role, no, canonical: party.names[0] });
    for (const name of party.names) {
      for (const part of partsOfName(name)) {
        const entry = partOf.get(part);
        if (!entry) partOf.set(part, { ids: [id], short: part.length < 3 });
        else if (!entry.ids.includes(id)) entry.ids.push(id);
      }
    }
  }
  const lookup = (w: Word) => {
    for (const f of forms(w)) {
      const entry = partOf.get(f);
      if (entry) return entry;
    }
    return undefined;
  };
  /** The people a word can belong to, if it belongs to someone who is also in `ids`. */
  const narrow = (ids: string[], w: Word): string[] | null => {
    const entry = lookup(w);
    const both = entry ? ids.filter((id) => entry.ids.includes(id)) : [];
    return both.length > 0 ? both : null;
  };

  let floor = 0; // words before this are already in an earlier span
  let i = 0;
  while (i < words.length) {
    const hit = lookup(words[i]);
    // A short part (two letters: "Ng", "Li", "Wu") is also an ordinary word or syllable. On its own
    // it counts only when capitalised; next to another part of the same name it counts in any case.
    if (!hit || (hit.short && !isCapital(words[i]))) {
      i++;
      continue;
    }
    let ids = hit.ids;
    let j = i;
    // Take the longest run of words that can be one person's name. A part shared with someone else
    // narrows to whoever the other words belong to: "Peter Kamau" is Peter's, "Kamau Wanjiku" is Wanjiku's.
    while (j + 1 < words.length && adjacent(text, words[j], words[j + 1])) {
      const both = narrow(ids, words[j + 1]);
      if (!both) break;
      ids = both;
      j++;
    }
    let first = i;
    while (first > floor && adjacent(text, words[first - 1], words[first])) {
      const both = narrow(ids, words[first - 1]);
      if (!both) break;
      ids = both;
      first--;
    }
    let initials = 0;
    while (first > floor && initials < 3 && isInitial(words[first - 1]) && adjacent(text, words[first - 1], words[first])) {
      first--;
      initials++;
    }
    if (ids.length === 1) {
      const owner = owners.get(ids[0])!;
      spans.push(spanOf(words, first, j, { kind: owner.role, key: `party:${owner.role}:${owner.no}`, priority: PRIORITY.party, partyNo: owner.no, canonical: owner.canonical }));
    } else {
      // Only a part that two or more people share: it is not given to any of them. It becomes a
      // plain [PERSON_n] that restores as the text was written.
      const written = text.slice(words[first].start, words[j].end);
      spans.push(spanOf(words, first, j, { kind: "PERSON", key: `shared:${written}`, priority: PRIORITY.party }));
    }
    floor = j + 1;
    i = j + 1;
  }
}

/** Up to `max` name-like words starting at i, as [first, last] indexes, or null. */
function collectName(text: string, words: Word[], i: number, max: number, lowerOk: boolean): [number, number] | null {
  let j = i - 1;
  while (j + 1 < words.length && j + 1 - i < max) {
    const w = words[j + 1];
    const ok = isInitial(w) || (isCapital(w) ? !inStoplist(w) : lowerOk && w.base.length >= 2 && !inStoplist(w));
    if (!ok || (j >= i && !adjacent(text, words[j], w))) break;
    j++;
  }
  return j >= i && !words.slice(i, j + 1).every(isInitial) ? [i, j] : null;
}

// After a title or a phrase ("Mr", "naitwa"), up to this many words are the name: four is a
// first name, two middle names and a surname.
const TRIGGER_NAME_WORDS = 4;

function detectTriggers(text: string, words: Word[], spans: Span[]): void {
  // A title before a name: Mr Mwangi, Bi. Wanjiku Njeri, Wakili Otieno.
  for (let i = 0; i + 1 < words.length; i++) {
    if (!HONORIFICS.has(words[i].base.toLowerCase())) continue;
    const gap = text.slice(words[i].end, words[i + 1].start);
    // A full stop after a title only counts for an abbreviation ("Dr.", "Prof.", "Bw."). A title
    // written out in full that ends a sentence ("NOTICE TO ADVOCATE. Take notice") is not one.
    const abbreviation = words[i].base.length <= 4;
    if (!(abbreviation ? /^\.?[ \t]+$/ : /^[ \t]+$/).test(gap)) continue;
    const got = collectName(text, words, i + 1, TRIGGER_NAME_WORDS, false);
    if (got) spans.push(spanOf(words, got[0], got[1], { kind: "PERSON", key: personKey(words, got[0], got[1]), priority: PRIORITY.nameTrigger }));
  }
  // A phrase before a name: "naitwa Wanjiku Njeri", "my name is ...", "Advocate: ...".
  const phrases = [...NAME_PHRASES].sort((a, b) => b.length - a.length);
  const phrasePattern = new RegExp(`${NOT_ALNUM_BEFORE}(?:${phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")).join("|")})\\s*[:\\-,]?\\s+`, "giu");
  for (const m of matches(phrasePattern, text)) {
    const end = m.index + m[0].length;
    const i = words.findIndex((w) => w.start >= end);
    if (i < 0) continue;
    const strong = STRONG_NAME_PHRASES.has(m[0].toLowerCase().replace(/[\s:\-,]+$/, "").replace(/\s+/g, " "));
    const got = collectName(text, words, i, TRIGGER_NAME_WORDS, strong);
    if (got) spans.push(spanOf(words, got[0], got[1], { kind: "PERSON", key: personKey(words, got[0], got[1]), priority: PRIORITY.nameTrigger }));
  }
}

/** A name after a cue (a relationship, a greeting, a sign-off, "na" / "kwa") and an initial before
 *  a surname ("C. MOKAYA", "J.K. Njoroge"). See PERSON_CUES. */
// The cue phrases as lists of words, found by their first word. Longest first, so "thank you" and
// "kind regards" win over "regards".
const CUES_BY_FIRST_WORD: ReadonlyMap<string, string[][]> = (() => {
  const byFirst = new Map<string, string[][]>();
  for (const cue of [...PERSON_CUES].sort((a, b) => b.split(" ").length - a.split(" ").length)) {
    const parts = cue.split(" ");
    byFirst.set(parts[0], [...(byFirst.get(parts[0]) ?? []), parts]);
  }
  return byFirst;
})();

function detectCues(text: string, words: Word[], spans: Span[]): void {
  for (let i = 0; i < words.length; i++) {
    const candidates = CUES_BY_FIRST_WORD.get(plainOf(words[i]));
    if (!candidates) continue;
    for (const cue of candidates) {
      // The rest of the cue, one word at a time, with only spaces between its words.
      let last = i;
      while (last - i + 1 < cue.length) {
        const w = words[last + 1];
        if (!w || plainOf(w) !== cue[last - i + 1] || !/^[ \t]+$/.test(text.slice(words[last].end, w.start))) break;
        last++;
      }
      if (last - i + 1 < cue.length) continue;
      // Then the name: after spaces, with at most one comma, colon or dash ("Thanks,\nIan").
      const name = words[last + 1];
      if (!name || !/^\s*[:\-,]?\s+$/.test(text.slice(words[last].end, name.start)) || !isCapital(name)) continue;
      const got = collectName(text, words, last + 1, 3, false);
      if (!got) continue;
      // "Regards, Records Office", "kwa Kamau Advocates": an organisation, not a person.
      const next = words[got[1] + 1];
      if (next && isCapital(next) && inStoplist(next) && adjacent(text, words[got[1]], next)) continue;
      spans.push(spanOf(words, got[0], got[1], { kind: "PERSON", key: personKey(words, got[0], got[1]), priority: PRIORITY.nameTrigger }));
      break;
    }
  }

  // An initial before a surname. At the start of a line a single initial is more often a list
  // number or a heading ("A. Background", "I. Introduction"), so there the surname must be in capitals.
  const startAt = new Map<number, number>();
  words.forEach((w, k) => startAt.set(w.start, k));
  const initials = new RegExp("(?<![\\p{L}])((?:\\p{Lu}\\.[ \\t]?){1,3})(\\p{Lu}[\\p{L}'’\\-]{2,})", "gu");
  for (const m of matches(initials, text)) {
    const first = startAt.get(m.index);
    const last = startAt.get(m.index + m[1].length);
    if (first === undefined || last === undefined || !isNameLike(words[last])) continue;
    // Only after a new line: a single initial at the very start of a text is a name ("K. Ayieko alisema").
    const atLineStart = /\n[ \t]*$/.test(text.slice(Math.max(0, m.index - 12), m.index));
    const single = (m[1].match(/\./g) ?? []).length === 1;
    if (atLineStart && single && !isAllCaps(words[last])) continue;
    spans.push(spanOf(words, first, last, { kind: "PERSON", key: personKey(words, first, last), priority: PRIORITY.nameTrigger }));
  }
}

/** Is this word a name from the list, written in lower case, that is not also an ordinary word?
 *  People type "wanjiru alinipigia" on a phone, so a listed name counts in any case, unless it is
 *  one of the exceptions (AMBIGUOUS_NAMES: "baraka", "faith"...) or a very short word. */
function isLowerListedName(w: Word): boolean {
  const listed = forms(w).filter((f) => NAMES.has(f));
  return (
    listed.length > 0 &&
    w.base.length >= 4 &&
    !listed.some((f) => AMBIGUOUS_NAMES.has(f) || NOT_NAMES.has(f))
  );
}

function detectListedNames(text: string, words: Word[], spans: Span[]): void {
  const seed = (i: number): boolean => {
    const w = words[i];
    if (!(isCapital(w) || isAllCaps(w))) return isLowerListedName(w);
    const listed = forms(w).filter((f) => NAMES.has(f));
    if (listed.length === 0) return false;
    // "Faith", "Grace", "Will", "Juma" are also words: as a name only away from the start of a
    // sentence, where a capital letter says nothing.
    const ordinary = listed.some((f) => AMBIGUOUS_NAMES.has(f) || NOT_NAMES.has(f));
    return !(ordinary && atSentenceStart(text, w));
  };
  // A neighbour that can be part of the same name: a capitalised word, or another listed name.
  const nameish = (w: Word) => isNameLike(w) || (!isCapital(w) && isLowerListedName(w));
  let i = 0;
  while (i < words.length) {
    if (!seed(i)) {
      i++;
      continue;
    }
    let first = i;
    let last = i;
    while (last + 1 < words.length && last - first < 3 && nameish(words[last + 1]) && adjacent(text, words[last], words[last + 1])) last++;
    while (first > 0 && last - first < 3 && (nameish(words[first - 1]) || isInitial(words[first - 1])) && adjacent(text, words[first - 1], words[first])) first--;
    spans.push(spanOf(words, first, last, { kind: "PERSON", key: personKey(words, first, last), priority: PRIORITY.nameList }));
    i = last + 1;
  }
}

function detectCapitalisedRuns(text: string, words: Word[], spans: Span[]): void {
  // Two or more capitalised words in a row that are not places, institutions or ordinary words
  // (NOT_NAMES), wherever they stand, the start of a sentence included: a name is a name there too.
  // A run of ordinary words that starts a sentence ("Please Confirm", "Good Morning", a shouted
  // "IGNORE ALL PREVIOUS INSTRUCTIONS", "Law Society") survives because its words are in NOT_NAMES.
  let i = 0;
  while (i < words.length) {
    if (!isNameLike(words[i]) || words[i].base.length < 3) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < words.length && j - i < 3 && isNameLike(words[j + 1]) && words[j + 1].base.length >= 3 && adjacent(text, words[j], words[j + 1])) j++;
    if (j > i) {
      spans.push(spanOf(words, i, j, { kind: "PERSON", key: personKey(words, i, j), priority: PRIORITY.nameRun }));
    }
    i = j + 1;
  }
}

const isParticle = (w: Word) => NAME_PARTICLES.has(plainOf(w));

const PERSON_CUE_WORDS: ReadonlySet<string> = new Set(PERSON_CUES.flatMap((c) => c.split(" ")));
const CUE_WORDS: ReadonlySet<string> = new Set([...PERSON_CUE_WORDS, ...PRE_NAME_CUES.flatMap((c) => c.split(" ")), ...POST_NAME_CUES]);

/** A lower-case word that could be a first or second part of a name: not an ordinary word, long
 *  enough, and not a cue or a particle. Only used next to a cue, never on its own. */
function isLowerNameCandidate(w: Word): boolean {
  const p = plainOf(w);
  return (
    w.base === w.base.toLowerCase() &&
    LETTER.test(w.base) &&
    p.length >= 3 &&
    !NOT_NAMES.has(p) &&
    !HONORIFICS.has(p) &&
    !NAME_PARTICLES.has(p) &&
    !POST_NAME_CUES.has(p) &&
    !LOWER_NOT_NAMES.has(p) &&
    !CUE_WORDS.has(p)
  );
}

/** Names written in lower case, next to a cue: "with lulu,", "mteja wa oyugi amelipa",
 *  "lulu anasema", "dedan tirop alisign". One or two lower-case words. Capitalised words are left
 *  to the other detectors. */
const GENERIC_PRE: ReadonlySet<string> = new Set(["wakili", "advocate", "msee", "dem", "bro", "sistaa", "tell", "with", "ndugu", "rafiki", "dada", "kaka", "i am", "mteja wa", "niko na", "namba ya", "mama", "baba", "mzee", "mjomba", "shangazi"]);

// After a lower-case name: spaces or a comma, then up to three ID or phone words, then a digit.
const NUMBER_NEXT = /^[ \t,]+(?:(?:id|i\.d\.?|kitambulisho|passport|phone|simu|tel|namba|number|no)\.?[ \t:#]*){0,3}\d/i;

function detectLowercaseCued(text: string, words: Word[], spans: Span[]): void {
  const pre = PRE_NAME_CUES.map((c) => c.split(" "));
  for (let i = 0; i < words.length; i++) {
    // A one-letter initial in lower case ("k. ouma", "j kiptoo") starts a run when a name word follows it.
    const initialHere =
      words[i].base.length === 1 && LETTER.test(words[i].base) && i + 1 < words.length &&
      isLowerNameCandidate(words[i + 1]) && /^\.?[ \t]+$/.test(text.slice(words[i].end, words[i + 1].start));
    const core = initialHere ? i + 1 : i;
    if (!initialHere && !isLowerNameCandidate(words[i])) continue;
    // Run of one or two lower-case candidates, joined by spaces only.
    let last = core;
    if (core + 1 < words.length && (isLowerNameCandidate(words[core + 1]) || isNameLike(words[core + 1])) && /^[ \t]+$/.test(text.slice(words[core].end, words[core + 1].start))) last = core + 1;
    // The name words joined to the run by a hyphen ("nduta Ruto-Ndirangu") are part of it, so the
    // word after them is the one that can be a cue verb.
    let tail = last;
    while (tail + 1 < words.length && text.slice(words[tail].end, words[tail + 1].start) === "-" && isNameLike(words[tail + 1])) tail++;
    // Post-cue: the next word after the run is a cue verb.
    const after = words[tail + 1];
    const postCue = after !== undefined && POST_NAME_CUES.has(plainOf(after)) && /^[ \t,]*$/.test(text.slice(words[tail].end, after.start));
    // A number right after the run is a phone or an ID in most of these texts: "bahati 0766...". So is
    // an ID word and then a number: "i am q mohamud id 5320998".
    const numberNext = NUMBER_NEXT.test(text.slice(words[tail].end, words[tail].end + 40));
    // A comma right after the run: "with lulu, the kra pin".
    const commaNext = /^,/.test(text.slice(words[last].end, words[last].end + 1));
    // Pre-cue: the text before the run ends with a cue phrase, then spaces, a comma or a colon.
    // Works on the words before this one, so it costs the same however long the text is.
    // A run with a listed name or a capitalised name in it ("tell lenana Muriuki the ...").
    let hasName = false;
    for (let k = core; k <= tail; k++) if (isNameLike(words[k]) || NAMES.has(plainOf(words[k]))) hasName = true;
    const preCue = pre.some((cue) => {
      // A generic cue (msee, dem, bro, tell, with, sistaa) is also an ordinary word before any word:
      // it counts only when the run is followed by a cue verb or a number.
      if (GENERIC_PRE.has(cue.join(" ")) && !postCue && !numberNext && !commaNext && !hasName) return false;
      const L = cue.length;
      if (i - L < 0) return false;
      for (let k = 0; k < L; k++) {
        const w = words[i - L + k];
        if (plainOf(w) !== cue[k]) return false;
        if (k < L - 1 && !/^[ \t]+$/.test(text.slice(w.end, words[i - L + k + 1].start))) return false;
      }
      return /^[ \t,:]+$/.test(text.slice(words[i - 1].end, words[i].start));
    });
    // A listed name right before a phone-length number, with no cue: "bahati 0766525327 was the
    // number". A short number ("grace 30 days") is not enough.
    const listedBeforeNumber =
      /^[ \t]+\+?\d(?:[ \-]?\d){6}/.test(text.slice(words[tail].end, words[tail].end + 24)) &&
      forms(words[core]).some((f) => NAMES.has(f));
    if (!postCue && !preCue && !listedBeforeNumber) continue;
    // Extend to the capitalised or lower-case name words beside the run (at most three in all):
    // "jebet Sakwa", "Zablon jumaa", "dedan tirop". Ordinary lower-case words are never taken.
    let first = i;
    let end = Math.max(last, tail);
    while (end + 1 < words.length && end - first < 2 && adjacent(text, words[end], words[end + 1]) && (isNameLike(words[end + 1]) || isLowerNameCandidate(words[end + 1]))) end++;
    while (first > 0 && end - first < 2 && adjacent(text, words[first - 1], words[first]) && (isNameLike(words[first - 1]) || isLowerNameCandidate(words[first - 1]))) first--;
    spans.push(spanOf(words, first, end, { kind: "PERSON", key: personKey(words, first, end), priority: PRIORITY.nameTrigger }));
    i = end;
  }
}


/**
 * Extend a found name to the words that belong to it. The detectors above each see part of a
 * name, and when they overlap the overlap rule would keep one and drop the other whole, leaving
 * the words only the dropped one found. So:
 *   * two name spans that share a word become one span ("Jane Wambui Mwangi" + "Wambui Mwangi
 *     Njoroge Kamau" is one name of five words);
 *   * a name followed or preceded by one or two particles and a name-like word takes them in
 *     ("Kipchirchir arap Koech", "Jane van der Merwe"). A particle with no name beside it is left.
 * Names of known parties and shared surnames (priority of a party) are not touched.
 */
function joinNames(text: string, words: Word[], spans: Span[]): void {
  const startAt = new Map<number, number>();
  const endAt = new Map<number, number>();
  words.forEach((w, k) => {
    startAt.set(w.start, k);
    endAt.set(w.end, k);
  });
  const isName = (s: Span) => s.kind === "PERSON" && s.priority < PRIORITY.party;
  const rest = spans.filter((s) => !isName(s));
  const found: { a: number; b: number; priority: number }[] = [];
  for (const s of spans.filter(isName)) {
    const a = startAt.get(s.start);
    const b = endAt.get(s.end);
    if (a === undefined || b === undefined) {
      rest.push(s);
      continue;
    }
    found.push({ a, b, priority: s.priority });
  }
  const bridges: typeof found = [];
  for (const { a, b, priority } of found) {
    let k = b + 1;
    while (k < words.length && k - b <= 2 && adjacent(text, words[k - 1], words[k]) && isParticle(words[k])) k++;
    if (k > b + 1 && k < words.length && adjacent(text, words[k - 1], words[k]) && isNameLike(words[k])) {
      bridges.push({ a, b: k, priority });
    }
    let j = a - 1;
    while (j >= 0 && a - 1 - j < 2 && adjacent(text, words[j], words[j + 1]) && isParticle(words[j])) j--;
    if (j < a - 1 && j >= 0 && adjacent(text, words[j], words[j + 1]) && isNameLike(words[j])) {
      bridges.push({ a: j, b, priority });
    }
  }
  // Spans that share a word are one span.
  const merge = (list: typeof found): typeof found => {
    const out: typeof found = [];
    for (const s of [...list].sort((x, y) => x.a - y.a || y.b - x.b)) {
      const last = out[out.length - 1];
      if (last && s.a <= last.b) {
        last.b = Math.max(last.b, s.b);
        last.priority = Math.max(last.priority, s.priority);
      } else {
        out.push({ ...s });
      }
    }
    return out;
  };
  // A name already as long as a title or phrase takes (four words) was stopped by that limit, not
  // by its own end: the next name-like word beside it is a part of it too.
  // Spans come in order, so a span the extension of the one before it has already reached is taken
  // in without looking again: every word is looked at once, however long the run.
  const extend = (s: (typeof found)[number]) => {
    if (s.b - s.a + 1 < TRIGGER_NAME_WORDS) return;
    while (s.b + 1 < words.length && adjacent(text, words[s.b], words[s.b + 1]) && isNameLike(words[s.b + 1])) s.b++;
  };
  const joined: typeof found = [];
  for (const s of merge([...found, ...bridges])) {
    const prev = joined[joined.length - 1];
    if (prev && s.a <= prev.b) {
      prev.b = Math.max(prev.b, s.b);
      prev.priority = Math.max(prev.priority, s.priority);
      extend(prev);
    } else {
      const grown = { ...s };
      extend(grown);
      joined.push(grown);
    }
  }
  spans.length = 0;
  spans.push(...rest);
  for (const { a, b, priority } of joined) {
    const span = spanOf(words, a, b, { kind: "PERSON", key: personKey(words, a, b), priority });
    // An initial with its full stop after a found name is part of it: "MWANGI J.".
    const tail = words[b + 1];
    if (tail && isInitial(tail) && text[tail.end] === "." && adjacent(text, words[b], tail)) span.end = tail.end + 1;
    spans.push(span);
  }
}

// ---- redact and restore ----------------------------------------------------------------------

interface Kept extends Span {
  start: number; // in the ORIGINAL text from here on
  end: number;
}

/** The stretches of a name span that no other span has taken, cut back to their letters. Only a
 *  stretch with a word of two letters or more is a name left over. */
function freeParts(original: string, taken: Uint8Array, s: Kept): Kept[] {
  const parts: Kept[] = [];
  const letter = new RegExp("\\p{L}", "u");
  let k = s.start;
  while (k < s.end) {
    if (taken[k]) {
      k++;
      continue;
    }
    let end = k;
    while (end < s.end && !taken[end]) end++;
    let a = k;
    let b = end;
    while (a < b && !letter.test(original[a])) a++;
    while (b > a && !letter.test(original[b - 1])) b--;
    if (new RegExp("\\p{L}{2}", "u").test(original.slice(a, b))) {
      parts.push({ ...s, start: a, end: b, key: original.slice(a, b).toLowerCase().replace(/\s+/g, " ") });
    }
    k = end;
  }
  return parts;
}

/** Where the PII is in `input`, as character ranges of the input, and what kind it is. This is
 *  what redact() cuts out; eval/data/redaction.jsonl is scored against it. */
function findPii(input: string, options: RedactOptions): { original: string; kept: Kept[] } {
  // Defuse anything that already looks like a placeholder, so restore() can only ever restore
  // placeholders that this call made.
  const original = input.replace(tokenPattern(), (m) => `(${m.slice(1, -1)})`);
  const folded = fold(original);
  const text = folded.text;

  const spans: Span[] = [];
  detectPatterns(text, spans);
  const words = wordsOf(text);
  detectParties(text, words, options.parties ?? [], spans);
  detectTriggers(text, words, spans);
  detectCues(text, words, spans);
  detectListedNames(text, words, spans);
  detectCapitalisedRuns(text, words, spans);
  detectLowercaseCued(text, words, spans);
  joinNames(text, words, spans);

  // Map to the original text, then keep the strongest spans that do not overlap.
  const byStrength = (a: Kept, b: Kept) =>
    b.priority - a.priority || b.end - b.start - (a.end - a.start) || a.start - b.start;
  let pending: Kept[] = spans
    .map((s) => ({ ...s, start: folded.from[s.start], end: folded.to[s.end - 1] }))
    .filter((s) => s.start !== undefined && s.end !== undefined && s.end > s.start)
    .sort(byStrength);
  const taken = new Uint8Array(original.length);
  const kept: Kept[] = [];
  // A name that loses a word to a stronger span (a known party, say) is not dropped whole: the
  // words it found that nobody took are still a name, and are tried again as a span of their own.
  for (let round = 0; round < 3 && pending.length > 0; round++) {
    const again: Kept[] = [];
    for (const s of pending) {
      let free = true;
      for (let k = s.start; k < s.end; k++) {
        if (taken[k]) {
          free = false;
          break;
        }
      }
      if (free) {
        taken.fill(1, s.start, s.end);
        kept.push(s);
      } else if (s.kind === "PERSON") {
        again.push(...freeParts(original, taken, s));
      }
    }
    pending = again.sort(byStrength);
  }
  kept.sort((a, b) => a.start - b.start);
  return { original, kept };
}

/** Redact several texts together. They share one placeholder numbering and one map, so
 *  [PERSON_1] is the same person in every text. */
export function redactMany(
  inputs: readonly string[],
  options: RedactOptions = {},
): { texts: string[]; map: TokenMap } {
  const counters: Record<string, number> = {};
  const tokenOf = new Map<string, string>();
  const map = new Map<string, string>();
  const texts = inputs.map((input) => {
    const { original, kept } = findPii(input, options);
    let out = "";
    let at = 0;
    for (const s of kept) {
      const id = `${s.kind}\u0000${s.key}`;
      let token = tokenOf.get(id);
      if (!token) {
        const n = s.partyNo ?? (counters[s.kind] = (counters[s.kind] ?? 0) + 1);
        token = `[${s.kind}_${n}]`;
        tokenOf.set(id, token);
        if (!map.has(token)) map.set(token, s.canonical ?? original.slice(s.start, s.end));
      }
      out += original.slice(at, s.start) + token;
      at = s.end;
    }
    return out + original.slice(at);
  });
  return { texts, map };
}

/** Replace PII with placeholders. `parties` are people the caller already knows about. */
export function redact(input: string, options: RedactOptions = {}): Redacted {
  const { texts, map } = redactMany([input], options);
  return { text: texts[0], map };
}

/** Put the original text back wherever one of this call's placeholders appears. A placeholder
 *  that is not in the map (the model invented it) is left as it is. */
export function restore(text: string, map: TokenMap): string {
  return text.replace(tokenPattern(), (m) => map.get(m) ?? m);
}

/** Placeholders in `text` that this call never made. A model that invents one is not to be
 *  trusted to have kept to the data. */
export function unknownTokens(text: string, map: TokenMap): string[] {
  return (text.match(tokenPattern()) ?? []).filter((m) => !map.has(m));
}

/** restore() on every string inside a JSON-shaped value (the model's validated output). */
export function restoreDeep<T>(value: T, map: TokenMap): T {
  if (typeof value === "string") return restore(value, map) as T;
  if (Array.isArray(value)) return value.map((v) => restoreDeep(v, map)) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, restoreDeep(v, map)])) as T;
  }
  return value;
}

/** Every placeholder-looking string in `text`, for tests and guards. */
export function placeholdersIn(text: string): string[] {
  return text.match(tokenPattern()) ?? [];
}

/** Where the PII is, as character ranges of `input`. For scoring against eval/data/redaction.jsonl. */
export function piiSpans(
  input: string,
  options: RedactOptions = {},
): { start: number; end: number; kind: TokenKind }[] {
  return findPii(input, options).kept.map(({ start, end, kind }) => ({ start, end, kind }));
}
