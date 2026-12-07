import { describe, it, expect } from "vitest";
import { redact } from "./redact";

// Numbers written in groups with spaces, dots or dashes: account numbers (4-4-5, 4-4-2, 4-4-3 digits),
// KRA PINs (letter, three groups of three digits, letter) and IDs (3+4 or 4+4 digits). Every number here
// is invented. The clean texts are ordinary: dates, amounts, times, M-Pesa codes and file references
// must come out unchanged.

const POSITIVE: [string, string][] = [
  ["the bank says 4300 4705 99124 is closed", "the bank says [ACCOUNT_1] is closed"],
  ["pay into 1234 5678 90 before friday", "pay into [ACCOUNT_1] before friday"],
  ["transfer to 1234 5678 901 today", "transfer to [ACCOUNT_1] today"],
  ["account 1234.5678.901 is his", "account [ACCOUNT_1] is his"],
  ["the account 1234-5678-90 was closed", "the account [ACCOUNT_1] was closed"],
  ["KRA PIN A 123 456 789 B is on the form", "KRA PIN [KRA_PIN_1] is on the form"],
  ["his pin is A-123-456-789-B", "his pin is [KRA_PIN_1]"],
  ["ID number 123 4567 is on the card", "ID number [ID_1] is on the card"],
  ["Kitambulisho 1234 5678 kimepotea", "Kitambulisho [ID_1] kimepotea"],
  ["ID No. 1234.5678 was given", "ID No. [ID_1] was given"],
  ["ID 12 345 678 was given", "ID [ID_1] was given"],
];

const CLEAN: string[] = [
  "the hearing is on 12 03 2026 at 10 30 in the morning",
  "we paid 45 000 shillings on the third of march",
  "the total was KES 1 500 000 and the balance is nil",
  "M-Pesa code QWE7 ABC123 came through on monday",
  "the file is ACC/2026/000123 and the second file is ACC 2026 000124",
  "the meeting moved to 14 00 hours, room 3 4 5",
  "the page numbers 1200 1300 are in the bundle",
  "from 1500 2000 shillings was the quote in march",
  "the receipt was dated 2026 12 07 and the amount 45 000.50 shillings",
  "call the office after lunch and bring the receipt",
  "the bundle has 1200 pages and 1300 exhibits",
];

describe("spaced numbers: accounts, KRA PINs and IDs", () => {
  it.each(POSITIVE)("redacts %s", (input, expected) => {
    expect(redact(input).text).toBe(expected);
  });

  it.each(CLEAN)("leaves an ordinary text alone: %s", (input) => {
    expect(redact(input).text).toBe(input);
  });
});

// IDs written with no ID word: 7 or 8 digits split 3+4 or 4+4 with one space. Only where the digits
// cannot be a date, a time, an amount, a phone part or a file reference.
const BARE_ID_POSITIVE: [string, string][] = [
  ["his card reads 1234 5678 and nothing else", "his card reads [ID_1] and nothing else"],
  ["the paper says 123 4567 on it", "the paper says [ID_1] on it"],
  ["the number 8765 4321 is on the copy", "the number [ID_1] is on the copy"],
];

const BARE_ID_CLEAN: string[] = [
  "the price was KSh 1234 5678 in total",
  "the bill was 1500 2000 shillings in march",
  "the receipt was dated 2025 1203 at the office",
  "the hearing is at 1200 1300 on monday",
  "the file is ACC/2026/000123 and nothing else",
  "the room is 123 1030 on the second floor",
];

describe("IDs with no ID word, written in two groups", () => {
  it.each(BARE_ID_POSITIVE)("redacts %s", (input, expected) => {
    expect(redact(input).text).toBe(expected);
  });

  it.each(BARE_ID_CLEAN)("leaves an ordinary text alone: %s", (input) => {
    expect(redact(input).text).toBe(input);
  });
});
