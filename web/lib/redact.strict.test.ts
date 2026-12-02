import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { redact, restore } from "./redact";

// Strict mode: off by default, more is redacted, and the text still comes back exactly.

const strict = { strict: true };
const roundTrip = (text: string): string => {
  const { text: out, map } = redact(text, strict);
  expect(restore(out, map), `restore of: ${out}`).toBe(text);
  return out;
};

describe("strict mode", () => {
  it("is off unless asked for: a lone unknown name with no clue stays", () => {
    const text = "The clerk spoke to Zxqwerty about the file yesterday.";
    expect(redact(text).text).toBe(text);
    expect(redact(text, { strict: false }).text).toBe(text);
  });

  it("takes a capitalised word that is not an ordinary word, away from the start of a sentence", () => {
    expect(roundTrip("The clerk spoke to Zxqwerty about the file yesterday.")).toBe("The clerk spoke to [PERSON_1] about the file yesterday.");
    expect(roundTrip("We met Zxqwerty Plmokn and Vbnmlk.")).toBe("We met [PERSON_1] and [PERSON_2].");
  });

  it("leaves ordinary words alone: places, days, institutions, the start of a sentence", () => {
    for (const text of [
      "The hearing is on Monday at the Nairobi offices of the Commission.",
      "Please confirm the date. Thanks for the quick reply.",
      "Dear Sir/Madam, the Law Society of Kenya was copied in.",
      "Nilituma pesa kwa M-Pesa lakini ujumbe haukufika.",
    ]) {
      expect(roundTrip(text)).toBe(text);
    }
  });

  it("a word that starts a sentence counts when it is in capitals or a listed name", () => {
    expect(roundTrip("It was late. WANJIKU left.")).toBe("It was late. [PERSON_1] left.");
    expect(roundTrip("It was late. Wanjiku left.")).toBe("It was late. [PERSON_1] left.");
  });

  it("everything the default mode redacts is still redacted", () => {
    const text = "Mr Zxqwerty paid 0712 345 678, ID 12345678, to wanjiku@example.com.";
    const plain = redact(text).text;
    const out = redact(text, strict).text;
    for (const placeholder of ["PHONE", "ID", "EMAIL"]) expect(out).toContain(placeholder);
    expect(out).toBe(plain);
  });

  it("known parties keep their roles in strict mode", () => {
    const out = redact("Peter Otieno paid Wanjiku Kamau", { strict: true, parties: [{ role: "ADVOCATE", names: ["Peter Otieno"] }, { role: "COMPLAINANT", names: ["Wanjiku Kamau"] }] }).text;
    expect(out).toBe("[ADVOCATE_1] paid [COMPLAINANT_1]");
  });
});

describe("strict mode restores exactly", () => {
  it("each way of writing a name has its own placeholder, and comes back as written", () => {
    const text = "We met Zxqwerty, then ZXQWERTY, then zxqwerty? No: Zxqwerty again.";
    const { text: out, map } = redact(text, strict);
    expect(restore(out, map)).toBe(text);
    expect(out).not.toMatch(/Zxqwerty|ZXQWERTY/); // the lower-case one has no capital to go by
  });

  it("random sentences with random capitalised words and any case", () => {
    const word = fc.constantFrom("Zxqwerty", "ZXQWERTY", "Plmokn", "plmokn", "Vbnmlk", "Nairobi", "Monday", "paid", "the", "Qwrtyp", "Asdfgh");
    fc.assert(
      fc.property(fc.array(word, { minLength: 1, maxLength: 12 }), fc.constantFrom(", ", " ", ". ", "\n"), (words, glue) => {
        const text = `see ${words.join(glue)} today`;
        const { text: out, map } = redact(text, strict);
        expect(restore(out, map)).toBe(text);
      }),
      { numRuns: 300 },
    );
  });

  it("a placeholder the model invents is still not restored", () => {
    const { map } = redact("We met Zxqwerty today", strict);
    expect(restore("[PERSON_9] and [PERSON_1]", map)).toBe("[PERSON_9] and Zxqwerty");
  });
});

describe("strict mode is not used by callLlm yet", () => {
  it("llm.ts does not turn it on (the choice is the user's, with the numbers)", () => {
    const source = readFileSync(new URL("./llm.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/strict/i);
  });
});
