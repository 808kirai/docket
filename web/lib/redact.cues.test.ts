import { describe, it, expect } from "vitest";
import { redact, restore } from "./redact";

// Names with no title and no list hit are found from the words around them: a relationship, a
// greeting, a sign-off, "na" / "kwa", an initial. Invented texts, none from the case tables
// (eval/data/redaction-recall-*.jsonl). Each test failed before the cue was added.

const roundTrip = (text: string): string => {
  const { text: out, map } = redact(text);
  expect(restore(out, map), `restore of: ${out}`).toBe(text);
  return out;
};

describe("a name after a relationship word", () => {
  it.each([
    ["my brother Zxqwerty told me to wait", "my brother [PERSON_1] told me to wait"],
    ["I gave it to my sister Plmokn on Friday", "I gave it to my sister [PERSON_1] on Friday"],
    ["my uncle Vbnmlk sold the plot", "my uncle [PERSON_1] sold the plot"],
    ["Kaka yangu Zxqwerty alikuja jana", "Kaka yangu [PERSON_1] alikuja jana"],
    ["Nilimwambia dada yangu Plmokn", "Nilimwambia dada yangu [PERSON_1]"],
    ["rafiki yangu Vbnmlk ameshauri hivyo", "rafiki yangu [PERSON_1] ameshauri hivyo"],
  ])("%s", (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it("a relationship word before an ordinary word is left alone", () => {
    expect(roundTrip("my brother lives in the plot next door")).toBe("my brother lives in the plot next door");
    expect(roundTrip("Nilimwambia dada yangu kesho")).toBe("Nilimwambia dada yangu kesho");
  });
});

describe("a name after a greeting or before a sign-off", () => {
  it.each([
    ["Hi Zxqwerty, please send the file", "Hi [PERSON_1], please send the file"],
    ["Hello Plmokn and welcome", "Hello [PERSON_1] and welcome"],
    ["Dear Vbnmlk,\n\nWe have your letter.", "Dear [PERSON_1],\n\nWe have your letter."],
    ["Habari Zxqwerty, ile pesa imefika", "Habari [PERSON_1], ile pesa imefika"],
    ["Pole Plmokn, nimekuona leo", "Pole [PERSON_1], nimekuona leo"],
    ["Please confirm.\n\nThanks,\nVbnmlk", "Please confirm.\n\nThanks,\n[PERSON_1]"],
    ["Regards,\nZxqwerty", "Regards,\n[PERSON_1]"],
    ["Kind regards\nPlmokn Qwrtyp", "Kind regards\n[PERSON_1]"],
    ["Asante sana. Cheers, Vbnmlk", "Asante sana. Cheers, [PERSON_1]"],
  ])("%s", (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it.each([
    "Hello team, the meeting moves",
    "Hi Everyone, welcome",
    "Dear Team,\n\nPlease note the change.",
    "Dear Customer, your request is received.",
    "Thanks Again for the quick reply.",
    "Dear Sir/Madam, I write to complain.",
    "Thanks for your message.",
    "Regards,\nRecords Office",
    "Kind regards,\nThe Complaints Desk",
    "Best regards,\nCustomer Care Team",
  ])("is left alone: %j", (text) => {
    expect(roundTrip(text)).toBe(text);
  });
});

describe("a name after na or kwa", () => {
  it.each([
    ["Niko na Zxqwerty kesho", "Niko na [PERSON_1] kesho"],
    ["Nilituma pesa kwa Plmokn jana", "Nilituma pesa kwa [PERSON_1] jana"],
    ["Tulikutana na Vbnmlk Qwrtyp ofisini", "Tulikutana na [PERSON_1] ofisini"],
  ])("%s", (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it.each([
    "Nilipeleka malalamiko kwa Tume ya Malalamiko ya Mawakili jana.",
    "Tunamshukuru kwa Mungu kwa kila jambo.",
    "Nimeenda kwa Mahakama Kuu leo.",
    "Niko na wakili wangu kesho.",
    "Tulikutana na Mkurugenzi Mkuu jana.",
    "Nilienda kwa Kenya Power ofisini.",
  ])("is left alone: %j", (text) => {
    expect(roundTrip(text)).toBe(text);
  });
});

describe("an initial before a surname", () => {
  it.each([
    ["paid to C. ZXQWERTY today", "paid to [PERSON_1] today"],
    ["cheque from J.K. Plmokn on Monday", "cheque from [PERSON_1] on Monday"],
    ["received by A. Vbnmlk", "received by [PERSON_1]"],
  ])("%s", (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it("an initial after a found name is part of it", () => {
    expect(roundTrip("c/o Wanjiku J. paid the fee")).toBe("c/o [PERSON_1] paid the fee");
    expect(roundTrip("TRF TO ZXQWERTY PLMOKN J. CR")).toBe("TRF TO [PERSON_1] CR");
  });

  it.each([
    "P.O. Box 55, Thika",
    "Please see Annex A. attached",
    "Ref. No. 45 dated 3 March",
    "Plan B. is to wait",
  ])("is left alone: %j", (text) => {
    expect(roundTrip(text)).toBe(text);
  });
});

describe("a precision miss: statement merchants", () => {
  it("a utility paid by M-Pesa is not a person", () => {
    expect(roundTrip("Confirmed. Ksh500.00 paid to KPLC PREPAID for account 14253")).toBe(
      "Confirmed. Ksh500.00 paid to KPLC PREPAID for account 14253",
    );
  });
});
