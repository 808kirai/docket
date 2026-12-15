import { describe, it, expect } from "vitest";
import { redact } from "./redact";

// Each guard of the short spaced phone rule (PHONE_SHORT_SPACED in redact.ts) and of the ID filler
// words has a test here that fails when that guard is taken out. The numbers use the 2-2-3 shape
// ("07 99 938"), which no other rule takes, so only the phone rule can change these texts. Every
// number is invented.

describe("the short phone rule: at least 7 digits", () => {
  it.each(["bring 07 500 forms today", "the totals were 01 230 on the sheet"])("leaves %s", (input) => {
    expect(redact(input).text).toBe(input);
  });
});

describe("the short phone rule: at most 10 digits", () => {
  it("leaves a 12-digit run in short groups", () => {
    const input = "the code 071 23 456 789 012 is on the box";
    expect(redact(input).text).toBe(input);
  });
});

describe("the short phone rule: no currency before it", () => {
  it.each(["we paid KSh 07 123 456 at the bank", "the bill was KES 07 99 938 in all", "Sh. 01 22 333 was paid"])(
    "leaves %s",
    (input) => {
      expect(redact(input).text).toBe(input);
    },
  );
});

describe("the short phone rule: not glued after a slash, colon, dash, dot, comma or digit", () => {
  it.each([
    "file 2026/07 99 938 is open",
    "time 10:07 99 938 later",
    "code A-07 99 938 here",
    "value 3.07 99 938 here",
    "list 4,07 99 938 here",
  ])("leaves %s", (input) => {
    expect(redact(input).text).toBe(input);
  });
});

describe("the short phone rule: not followed by a digit, slash, colon, dash or decimal", () => {
  it.each([
    "ref 07 99 938/2026 is open",
    "time 07 99 938:30 later",
    "code 07 99 938-1 here",
    "total 07 99 938.50 now",
    "total 07 99 938,50 now",
  ])("leaves %s", (input) => {
    expect(redact(input).text).toBe(input);
  });

  it("still takes the number before a full stop or comma that ends a sentence", () => {
    expect(redact("call 07 99 938. Thanks").text).toBe("call [PHONE_1]. Thanks");
    expect(redact("call 07 99 938, then wait").text).toBe("call [PHONE_1], then wait");
  });
});

describe("ID filler words yake, wake, his, her", () => {
  // Five digits are too short for any bare-number rule: only the ID keyword rule, reading past the
  // filler word, can label them.
  it.each([
    ["id yake 12345 iko kwa file", "id yake [ID_1] iko kwa file"],
    ["kitambulisho wake 54321 kimepotea", "kitambulisho wake [ID_1] kimepotea"],
    ["passport his 67890 was copied", "passport his [ID_1] was copied"],
    ["passport her 13579 was copied", "passport her [ID_1] was copied"],
  ])("redacts %s", (input, expected) => {
    expect(redact(input).text).toBe(expected);
  });
});
