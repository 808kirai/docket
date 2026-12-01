import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { redact, restore } from "./redact";
import type { Party } from "./redact";

// A name found by one detector is extended to the neighbours that belong to it: words another
// detector found, the particle that joins "Kipchirchir arap Koech", a fourth part after a title.
// Invented names only. Each test failed before the change.

const roundTrip = (text: string, options = {}) => {
  const { text: out, map } = redact(text, options);
  expect(restore(out, map), `restore of: ${out}`).toBe(text);
  return out;
};

describe("two detectors find different parts of one name: the name is one span", () => {
  it.each([
    ["My name is Jane Wambui Mwangi Njoroge Kamau and I complain", "My name is [PERSON_1] and I complain"],
    ["Bw. Otieno Odhiambo Ouma Oloo wrote", "Bw. [PERSON_1] wrote"],
    ["I gave it to Mary Wanjiku Njeri Kamau Mwangi yesterday", "I gave it to [PERSON_1] yesterday"],
    ["Dr. Achieng Otieno Onyango Omondi Okello wrote", "Dr. [PERSON_1] wrote"],
  ])("%s", (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it("a name of unknown words after a title or phrase, four parts long", () => {
    expect(roundTrip("Mr Zxqwerty Plmokn Vbnmlk Asdfgh signed")).toBe("Mr [PERSON_1] signed");
    expect(roundTrip("naitwa Zxqwerty Plmokn Vbnmlk Asdfgh nina malalamiko")).toBe("naitwa [PERSON_1] nina malalamiko");
  });

  it("random names of two to seven unknown capitalised words are redacted whole and restore exactly", () => {
    const letters = "abcdefghijklmnopqrstuvwxyz".split("");
    // Every random word has a pair of letters that no English, Kiswahili or Sheng word has ("zx",
    // "qj"...), so it cannot be an ordinary word. Without that, a random word now and then is one
    // the redactor correctly leaves alone (a stop word such as "print"), and the property fails
    // without any leak. The length (5 to 9 letters) and the number of words (2 to 7) are as before.
    const rare = fc.constantFrom("zx", "xz", "qx", "xq", "qz", "zq", "jq", "qj", "vx", "xv");
    const some = (min: number, max: number) => fc.array(fc.constantFrom(...letters), { minLength: min, maxLength: max }).map((c) => c.join(""));
    const word = fc.tuple(some(1, 4), rare, some(1, 3)).map(([a, pair, b]) => a + pair + b).filter((w) => w.length >= 5);
    const title = (s: string) => s[0].toUpperCase() + s.slice(1);
    fc.assert(
      fc.property(fc.array(word, { minLength: 2, maxLength: 7 }), fc.constantFrom("Mr", "Bi.", "Wakili", "naitwa", "my name is"), (parts, lead) => {
        const text = `see ${lead} ${parts.map(title).join(" ")} today`;
        const { text: out, map } = redact(text);
        for (const p of parts) expect(out.toLowerCase(), `${p} left in: ${out}`).not.toContain(p);
        expect(restore(out, map)).toBe(text);
      }),
      { numRuns: 200 },
    );
  });
});

describe("a particle joins the parts of one name", () => {
  it.each([
    ["he met Wanjiru wa Njoroge at the bank", "he met [PERSON_1] at the bank"],
    ["The advocate is Ali bin Hassan of Mombasa", "The advocate is [PERSON_1] of Mombasa"],
    ["Fatuma binti Hassan received the money", "[PERSON_1] received the money"],
    ["Kipchirchir arap Koech was the witness", "[PERSON_1] was the witness"],
    ["Mr Kipchirchir arap Koech signed", "Mr [PERSON_1] signed"],
    ["Letoya ole Sankale is the advocate", "[PERSON_1] is the advocate"],
    ["Jane van der Merwe and Peter de Souza attended", "[PERSON_1] and [PERSON_2] attended"],
    ["Said Mohamed al Hassan sent it", "[PERSON_1] sent it"],
    ["Advocate Ng'ang'a Wa Thiong'o called", "Advocate [PERSON_1] called"],
  ])("%s", (text, expected) => {
    expect(roundTrip(text)).toBe(expected);
  });

  it("a particle next to nothing that is a name is left alone", () => {
    expect(roundTrip("Wanjiku wa mtoto came")).toBe("[PERSON_1] wa mtoto came");
    expect(roundTrip("the ole house was sold")).toBe("the ole house was sold");
    expect(roundTrip("he is de facto the owner")).toBe("he is de facto the owner");
  });

  it("a particle before a place or an institution does not pull it into the name", () => {
    expect(roundTrip("Wanjiku wa Nairobi came")).toBe("[PERSON_1] wa Nairobi came");
    expect(roundTrip("Peter de Law Society came")).not.toContain("Peter");
    expect(roundTrip("Peter de Law Society came")).toContain("Law Society");
  });

  it("only two particles in a row are joined", () => {
    const out = roundTrip("Jane van der Merwe and Peter von der den Merwe sat");
    expect(out.startsWith("[PERSON_1] and")).toBe(true);
  });
});

describe("ordinary text is not touched by the extension", () => {
  // No person in any of these: the output must be the input. A small sample, not a precision
  // figure; the independent figure comes from eval/data/redaction.jsonl.
  const ORDINARY = [
    "Dear Sir, I write to complain about the conduct of the advocate who handled the sale of my plot in Kitengela. The Advocates Complaints Commission asked me to attach a copy of the sale agreement. Please acknowledge receipt of this letter.",
    "NOTICE TO ADVOCATE. Take notice that a complaint has been lodged against you. You are required to respond within the period set out in the Act. The Secretary, Advocates Complaints Commission, Nairobi.",
    "On Monday 3 March the sum of KSh 45,000 was paid by M-Pesa. The next payment was due on Friday 14 March at the Nairobi West branch. The Disciplinary Tribunal sits in Nairobi on the first Tuesday of every month.",
    "Habari za asubuhi. Nimepokea ujumbe wako wa jana. Pesa zilitumwa kupitia M-Pesa Jumatatu. Tafadhali tuma risiti ya malipo ya kodi ya nyumba.",
    "Nilipeleka malalamiko kwa Tume ya Malalamiko ya Mawakili jana. Mteja wa zamani alisema pesa zitarudishwa wiki ijayo. Nijulishe hatua inayofuata.",
    "The court found that the money was held de facto on trust. The ole house in Kitengela was sold by the bank. Al Jazeera reported on the case in March.",
    "Thank you for contacting Customer Care. Your reference is ACC/2025/0412. We will reply within the time set by the Commission. Kind regards, The Complaints Desk.",
    "The Law Society of Kenya, the Judiciary Ombudsman and the Judicial Service Commission were all named in the report that the Senior Officer reviewed on Wednesday.",
  ];

  it.each(ORDINARY.map((t) => [t.slice(0, 50), t]))("%s…", (_label, text) => {
    expect(redact(text).text).toBe(text);
  });

  it("a title written out in full that ends a sentence does not take the next word", () => {
    expect(redact("NOTICE TO ADVOCATE. Take notice that a complaint was lodged.").text).toBe(
      "NOTICE TO ADVOCATE. Take notice that a complaint was lodged.",
    );
    expect(redact("Reply from the Advocate. Please confirm.").text).toBe("Reply from the Advocate. Please confirm.");
  });

  it("an abbreviated title with its full stop still takes the name", () => {
    expect(redact("Prof. Zxqwerty Plmokn spoke").text).toBe("Prof. [PERSON_1] spoke");
    expect(redact("Dr. Zxqwerty spoke").text).toBe("Dr. [PERSON_1] spoke");
    expect(redact("Bw. Zxqwerty Plmokn spoke").text).toBe("Bw. [PERSON_1] spoke");
    expect(redact("Advocate Zxqwerty Plmokn spoke").text).toBe("Advocate [PERSON_1] spoke");
  });

  it("a job title is not a name, and the name after it still is", () => {
    expect(redact("the Senior Officer reviewed it").text).toBe("the Senior Officer reviewed it");
    expect(redact("the Senior Officer Zxqwerty reviewed it").text).toBe("the Senior Officer [PERSON_1] reviewed it");
    expect(redact("Officer Wanjiku reviewed it").text).toBe("Officer [PERSON_1] reviewed it");
  });
});

describe("extending names takes time in proportion to the text", () => {
  it.each([
    ["a run of 2,200 capitalised words", "Zxqwerty ".repeat(2200)],
    ["names joined by a particle", "Wanjiku wa Kamau ".repeat(1200)],
    ["names after a title", "Mr Zxqwerty Plmokn ".repeat(1100)],
    ["capitalised words joined by a particle", "Zxqwerty wa ".repeat(1700)],
  ])("%s", (_label, text) => {
    const start = performance.now();
    redact(text);
    expect(performance.now() - start).toBeLessThan(800);
  });
});

describe("a known party and a longer name found by another detector", () => {
  const complainant: Party = { role: "COMPLAINANT", names: ["Wanjiku Kamau"] };

  it("the party keeps its words, the rest of the name is still redacted", () => {
    const out = roundTrip("Wanjiku Kamau Otieno paid", { parties: [complainant] });
    expect(out).not.toContain("Otieno");
    expect(out).toMatch(/^\[COMPLAINANT_1\] \[PERSON_\d+\] paid$/);
  });

  it("the words before the party's name too", () => {
    const out = roundTrip("Mary Achieng Wanjiku Kamau paid", { parties: [complainant] });
    expect(out).not.toMatch(/Mary|Achieng/);
    expect(out).toContain("[COMPLAINANT_1]");
  });
});
