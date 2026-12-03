// One SMS segment is 160 GSM-7 characters. The app's messages use the ASCII part of GSM-7 only:
// letters, digits, space, and the plain punctuation that GSM-7 also has. Curly quotes, dashes and
// the backtick are not in GSM-7, and sending them would turn the whole message into a 70-character
// UCS-2 message. Characters of the GSM-7 extension table (^ { } \ [ ] ~ |) cost two characters each.
const EXTENSION = new Set(['^', '{', '}', '\\', '[', ']', '~', '|']);

/** True when every character is in the ASCII subset of GSM-7 (CR, LF and printable ASCII, no backtick). */
export function isGsm7(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const printable = code >= 0x20 && code <= 0x7e && ch !== '`';
    if (!(printable || ch === '\n' || ch === '\r')) return false;
  }
  return true;
}

/** Length in GSM-7 septets: an extension character takes two. */
export function gsm7Length(text: string): number {
  let n = 0;
  for (const ch of text) n += EXTENSION.has(ch) ? 2 : 1;
  return n;
}

export const SINGLE_SEGMENT = 160;
