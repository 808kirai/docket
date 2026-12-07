// The one parser for KES amounts typed by a person, shared by the intake and the advocate's answer.
// Accepted: an optional prefix (KES, KSh, Sh, with an optional dot), digits with commas only as groups of
// three, an optional decimal point with one or two digits, and an optional "/=" suffix. Anything else
// (a loose space, commas in the wrong place, a sign, three decimals) is refused, never guessed. Integer
// cents only; no float arithmetic.
export const MAX_KES_CENTS = 10_000_000_000_000; // KES 100 billion: far above any complaint, inside safe integers

const PREFIX = /^(kes|ksh|sh)\.?\s*/i;
const SUFFIX = /\/=$/;
const AMOUNT = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

export function parseKesToCents(text: string, maxCents: number = MAX_KES_CENTS): number | null {
  const cleaned = text.trim().replace(PREFIX, "").replace(SUFFIX, "").trim();
  const m = AMOUNT.exec(cleaned);
  if (!m) return null;
  const whole = Number(m[1].replace(/,/g, ""));
  const cents = whole * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  return Number.isSafeInteger(cents) && cents <= maxCents ? cents : null;
}
