import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { redact } from "./redact";

// Recall fixes from the dev set (eval/data/redaction-dev.jsonl): mobile numbers typed in short spaced
// groups, and lower-case names beside weak cues. Every name and number here is invented. The clean
// texts must come out unchanged: dates, amounts and ordinary words next to the same cues.

const POSITIVE: [string, string][] = [
  // Short spaced mobile numbers, often cut short when typed.
  ["call 07 88 412 when you read this", "call [PHONE_1] when you read this"],
  ["nicheki 07 15 276 ama mail", "nicheki [PHONE_1] ama mail"],
  ["his line is 071 23 456 now", "his line is [PHONE_1] now"],
  ["text 07 12 34 567 tonight", "text [PHONE_1] tonight"],
  // An ID after "yake" or "his".
  ["id yake 4471 3302 iko kwa file", "id yake [ID_1] iko kwa file"],
  ["his id 5512 0987 is on the form", "his id [ID_1] is on the form"],
];

const NAMED: [string, string][] = [
  // A hyphen between the run and the cue verb.
  ["temo Kiboi-Langili told me the file is closed", "temo Kiboi-Langili"],
  // An ID word and then a number after the name.
  ["i am z oduya id 6612904 please send it", "z oduya"],
  ["i am pendo marwa id 70012345 please call", "pendo marwa"],
  // A weak cue ("tell", "with") next to a listed or capitalised name.
  ["tell selen Kimani the money is not back", "selen Kimani"],
  // A listed name right before a number, with no cue.
  ["imani 0711000222 was the line i used", "imani"],
];

const CLEAN: string[] = [
  "the hearing is on 07 12 2026 in the morning",
  "we paid KSh 07 500 at the counter",
  "the totals were 01 23 and 07 12 on the sheet",
  "niko na proof, nitatuma kesho",
  "tell the office the file is closed",
  "with thanks, the records office",
  "grace 30 days to pay the balance",
  "baraka 2 of the bundle is missing",
  "the bundle has 1200 pages and 1300 exhibits",
];

describe("short spaced phone numbers and IDs after his/yake", () => {
  it.each(POSITIVE)("redacts %s", (input, expected) => {
    expect(redact(input).text).toBe(expected);
  });
});

describe("lower-case names beside weak cues", () => {
  it.each(NAMED)("redacts the name in %s", (input, name) => {
    const out = redact(input);
    expect(out.text).not.toContain(name);
    expect([...out.map.values()]).toContain(name);
  });
});

describe("clean texts stay as they are", () => {
  it.each(CLEAN)("leaves %s", (input) => {
    expect(redact(input).text).toBe(input);
  });
});

describe("property: a mobile number in short spaced groups is always redacted", () => {
  it("07 or 01, then groups of 2 or 3 digits ending in three, 7 to 10 digits in all", () => {
    const group = (n: number) => fc.stringMatching(new RegExp(`^\\d{${n}}$`));
    const number = fc
      .tuple(fc.constantFrom("07", "01"), fc.array(fc.constantFrom(2, 3), { minLength: 1, maxLength: 2 }))
      .chain(([prefix, sizes]) => fc.tuple(fc.constant(prefix), ...sizes.map(group), group(3)))
      .map(([prefix, ...groups]) => [prefix, ...groups].join(" "))
      .filter((n) => {
        const digits = n.replace(/\D/g, "").length;
        return digits >= 7 && digits <= 10;
      });
    fc.assert(
      fc.property(number, (n) => {
        const out = redact(`please call ${n} today`).text;
        return !out.includes(n) && out.includes("[PHONE_1]");
      }),
      { numRuns: 200 },
    );
  });
});
