import { describe, it, expect } from "vitest";
import { piiSpans, redact, restore } from "./redact";

// Lower-case names next to cues, spaced 3+5 digit IDs, and a lower-case initial. Invented names and
// numbers only. Each case was a miss on the dev set before the change (eval/data/redaction-dev.jsonl);
// the practice set (eval/data/redaction-practice.jsonl) was written before tuning and is now tuned on.

const roundTrip = (text: string): string => {
  const { text: out, map } = redact(text);
  expect(restore(out, map), `restore of: ${out}`).toBe(text);
  return out;
};

describe("a lower-case name after a cue", () => {
  it.each([
    ["the receipts are with lulu, the kra pin is here", "the receipts are with [PERSON_1], the kra pin is here"],
    ["mteja wa oyugi amelipa pesa", "mteja wa [PERSON_1] amelipa pesa"],
    ["mimi ni sabuni ID 5496 nataka kujua", "mimi ni [PERSON_1] ID 5496 nataka kujua"],
    ["sistaa rehema anapiga simu kesho", "sistaa [PERSON_1] anapiga simu kesho"],
    ["nimemsend waniru hela kwa 4300470599", "nimemsend [PERSON_1] hela kwa [ACCOUNT_1]"],
    ["oshy ako na ksh 442,000", "[PERSON_1] ako na ksh 442,000"],
    ["lulu anasema hakupokea pesa", "[PERSON_1] anasema hakupokea pesa"],
    ["mtu anaitwa m sewa alichukua hela", "mtu anaitwa [PERSON_1] alichukua hela"],
    ["niko na ochola, tunaenda kwa advocate", "niko na [PERSON_1], tunaenda kwa advocate"],
  ])("%s", (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it("a two-word lower-case name is one span, and a capitalised second part joins it", () => {
    expect(roundTrip("sistaa rehema chumo hajanijibu tangu jumatatu")).toBe("sistaa [PERSON_1] hajanijibu tangu jumatatu");
    expect(roundTrip("tell jebet Sakwa alisema ref 903690")).toBe("tell [PERSON_1] alisema ref 903690");
  });

  it("an initial in lower case starts the name", () => {
    expect(roundTrip("mteja wa k. ouma amelipa pesa")).toBe("mteja wa [PERSON_1] amelipa pesa");
    expect(roundTrip("p. mwangi told me the money is still with him")).toBe("[PERSON_1] told me the money is still with him");
  });
});

describe("ordinary lower-case words next to a cue are not names (precision)", () => {
  it.each([
    "the advocate did not reply and the money is still in the account",
    "please send the receipts for the deposit to the office on friday",
    "nimeshapeleka barua kwa ofisi ya tume lakini hakuna jibu bado",
    "mambo vipi leo niko poa, tuonane kesho",
    "mteja wa zamani alisema pesa zitarudishwa wiki ijayo",
    "tell me what to do with the file",
    "the case is with the court and the hearing is on monday",
  ])("is unchanged: %j", (text) => {
    expect(roundTrip(text)).toBe(text);
  });
});

describe("ID numbers written with a space after three digits, eight digits in all", () => {
  it.each([
    ["ni 443 13227 na jina langu", "443 13227"],
    ["kitambulisho 700 09600", "700 09600"],
  ])("%j", (text, id) => {
    const spans = piiSpans(text);
    const found = spans.some((s) => text.slice(s.start, s.end) === id);
    expect(found).toBe(true);
  });

  it("an amount or a date with spaces is left alone", () => {
    expect(roundTrip("KSh 150 00000")).toBe("KSh 150 00000");
    expect(roundTrip("on 2025 03 04")).toBe("on 2025 03 04");
  });
});
