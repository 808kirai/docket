import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { piiSpans, redact, restore } from "./redact";
import type { Party } from "./redact";

// Second review of the redactor (the party list, short name parts, the e-mail pattern). Each
// test here failed before its fix. Names are invented.

const party = (role: Party["role"], ...names: string[]): Party => ({ role, names });

describe("known parties: accents, curly apostrophes and other ways of writing a letter", () => {
  it.each([
    ["José Dembélé", "jose dembele came", "jose", "dembele"],
    ["José Dembélé", "José Dembélé came", "jose", "dembele"],
    ["Jose Dembele", "JOSÉ DEMBÉLÉ came", "jose", "dembele"],
    ["Zoë Müller", "Zoe Muller paid", "zoe", "muller"],
    ["Zoe Muller", "Zoë Müller paid", "zoe", "muller"],
    ["Ndung’u Kariuki", "Ndung'u Kariuki paid", "ndung", "kariuki"],
    ["Ndung'u Kariuki", "Ndung’u Kariuki paid", "ndung", "kariuki"],
    ["Ndung’u Kariuki", "ndung’u kariuki paid", "ndung", "kariuki"],
    ["Achieng’ O’Connor", "O'Connor paid", "connor", "connor"],
    ["Mary O’Connor", "Mary O’Connor’s plot", "connor", "mary"],
  ])("party %j, text %j", (name, text, a, b) => {
    const out = redact(text, { parties: [party("COMPLAINANT", name)] }).text.toLowerCase();
    expect(out, out).not.toContain(a);
    expect(out, out).not.toContain(b);
    expect(out).toContain("[complainant_1]");
  });

  it("a name the caller wrote with combining accents (decomposed) matches the composed text", () => {
    const decomposed = "Zoë Müller";
    const out = redact("Zoë Müller paid", { parties: [party("COMPLAINANT", decomposed)] }).text;
    expect(out).toBe("[COMPLAINANT_1] paid");
  });

  it("a name with a zero-width character or a full-width letter still matches", () => {
    const out = redact("Ｗａｎｊｉｋｕ Kamau paid", { parties: [party("COMPLAINANT", "Wan​jiku Kamau")] }).text;
    expect(out).toBe("[COMPLAINANT_1] paid");
  });

  it("a Kiswahili ending (-ni) still works with an accented name", () => {
    const out = redact("Nilimpa Dembélé wa Kamauni pesa", { parties: [party("COMPLAINANT", "Dembele Kamau")] }).text;
    expect(out.toLowerCase()).not.toContain("kamau");
    expect(out.toLowerCase()).not.toContain("dembel");
  });

  it("a random name is found whichever way the accents and apostrophes are written", () => {
    const base = fc.constantFrom("e", "o", "a", "u", "n", "k", "m", "g", "r", "t");
    const accent = fc.constantFrom("é", "ë", "ö", "ü", "á", "ñ", "’", "'");
    const part = fc
      .array(fc.oneof(base, accent), { minLength: 5, maxLength: 9 })
      .map((c) => `K${c.join("")}z`);
    const stripped = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’]/g, "'");
    fc.assert(
      fc.property(part, part, (first, second) => {
        fc.pre(stripped(first).toLowerCase() !== stripped(second).toLowerCase());
        const caller = `${first} ${second}`;
        for (const written of [caller, stripped(caller), stripped(caller).toUpperCase(), caller.replace(/’/g, "'")]) {
          const out = redact(`nilimpa ${written} jana`, { parties: [party("COMPLAINANT", caller)] }).text;
          expect(out, `${written} -> ${out}`).toBe("nilimpa [COMPLAINANT_1] jana");
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("known parties: a part of a name shared by two people", () => {
  const complainant = party("COMPLAINANT", "Wanjiku Kamau");
  const advocate = party("ADVOCATE", "Peter Kamau");
  const parties = [complainant, advocate];

  it("full names keep their own people, and the shared surname alone is neutral", () => {
    const text = "Wanjiku Kamau paid Peter Kamau, and Kamau wrote back.";
    const { text: out, map } = redact(text, { parties });
    expect(out).not.toContain("Kamau");
    expect(out.match(/\[COMPLAINANT_1\]/g)).toHaveLength(1);
    expect(out.match(/\[ADVOCATE_1\]/g)).toHaveLength(1);
    expect(out).toMatch(/\[PERSON_\d+\] wrote back/);
    expect(map.get("[COMPLAINANT_1]")).toBe("Wanjiku Kamau");
    expect(map.get("[ADVOCATE_1]")).toBe("Peter Kamau");
    expect(restore(out, map)).toBe(text);
  });

  it("the surname before the first name still goes to the right person", () => {
    expect(redact("Kamau Wanjiku", { parties }).text).toBe("[COMPLAINANT_1]");
    expect(redact("Kamau Peter", { parties }).text).toBe("[ADVOCATE_1]");
    expect(redact("KAMAU PETER", { parties }).text).toBe("[ADVOCATE_1]");
  });

  it("a first name that belongs to one person goes to that person, the surname beside it does not change it", () => {
    expect(redact("Wanjiku paid Peter", { parties }).text).toBe("[COMPLAINANT_1] paid [ADVOCATE_1]");
  });

  it("the shared surname is never given to either person, and restores as it was written", () => {
    const { text: out, map } = redact("Kamau came. KAMAU left.", { parties });
    expect(out).not.toMatch(/COMPLAINANT|ADVOCATE/);
    expect(out).not.toMatch(/kamau/i);
    expect(restore(out, map)).toBe("Kamau came. KAMAU left.");
  });

  it("two complainants in one role who share a surname", () => {
    const two = [party("COMPLAINANT", "Njeri Kamau"), party("COMPLAINANT", "John Kamau")];
    expect(redact("John Kamau paid Njeri Kamau", { parties: two }).text).toBe("[COMPLAINANT_2] paid [COMPLAINANT_1]");
    const alone = redact("Kamau paid", { parties: two }).text;
    expect(alone).not.toMatch(/COMPLAINANT/);
    expect(alone).not.toMatch(/kamau/i);
  });

  it("a name shared by every part ('Wanjiku Kamau' and 'Kamau Wanjiku') is still one person each way", () => {
    const flipped = [party("COMPLAINANT", "Wanjiku Kamau"), party("RESPONDENT", "Kamau Wanjiku")];
    const out = redact("Kamau Wanjiku", { parties: flipped }).text;
    expect(out).not.toMatch(/kamau|wanjiku/i);
  });

  it("random people who share a surname: each keeps their own placeholder, and restore gives the text back", () => {
    const letters = "abcdefghijklmnopqrstuvwxyz".split("");
    const part = fc.array(fc.constantFrom(...letters), { minLength: 4, maxLength: 9 }).map((c) => c.join(""));
    const title = (s: string) => s[0].toUpperCase() + s.slice(1);
    fc.assert(
      fc.property(part, part, part, (f1, f2, shared) => {
        fc.pre(new Set([f1, f2, shared]).size === 3);
        // The words of the text and the placeholders stay in the output on purpose: a name part
        // that is a piece of them ("paid", "then", "wrote") is not generated.
        fc.pre(![f1, f2, shared].some((p) => "paid then wrote [complainant_1] [advocate_1] [person_1]".includes(p)));
        const parts: Party[] = [party("COMPLAINANT", `${title(f1)} ${title(shared)}`), party("ADVOCATE", `${title(f2)} ${title(shared)}`)];
        const text = `${title(f1)} ${title(shared)} paid ${title(f2)} ${title(shared)}, then ${title(shared)} wrote.`;
        const { text: out, map } = redact(text, { parties: parts });
        expect(out.toLowerCase()).not.toContain(shared);
        expect(out).toMatch(/^\[COMPLAINANT_1\] paid \[ADVOCATE_1\], then \[PERSON_\d+\] wrote\.$/);
        expect(restore(out, map)).toBe(text);
      }),
      { numRuns: 150 },
    );
  });
});

describe("known parties: parts under three letters", () => {
  const ng = [party("COMPLAINANT", "Ng Wanjiku")];

  it("a capitalised short part is redacted on its own", () => {
    expect(redact("Ng paid the fee", { parties: ng }).text).toBe("[COMPLAINANT_1] paid the fee");
    expect(redact("NG paid the fee", { parties: ng }).text).toBe("[COMPLAINANT_1] paid the fee");
  });

  it("a short part next to another part of the same name is redacted, in any case", () => {
    expect(redact("wanjiku ng paid", { parties: ng }).text).toBe("[COMPLAINANT_1] paid");
    expect(redact("ng wanjiku paid", { parties: ng }).text).toBe("[COMPLAINANT_1] paid");
    expect(redact("Wanjiku Ng paid", { parties: ng }).text).toBe("[COMPLAINANT_1] paid");
  });

  it("a short part in lower case on its own is a known gap: it is an ordinary word too", () => {
    expect(redact("we went to ng later", { parties: ng }).text).toBe("we went to ng later");
  });

  it("a short part next to a part of ANOTHER person is not taken for this person", () => {
    const two = [party("COMPLAINANT", "Ng Wanjiku"), party("ADVOCATE", "Peter Otieno")];
    expect(redact("peter ng", { parties: two }).text).toBe("[ADVOCATE_1] ng");
  });

  it("short parts of more than one person keep their owners", () => {
    const two = [party("COMPLAINANT", "Li Wanjiku"), party("ADVOCATE", "Wu Otieno")];
    expect(redact("Li and Wu met", { parties: two }).text).toBe("[COMPLAINANT_1] and [ADVOCATE_1] met");
  });

  it("a part of three letters still counts in any case, as before", () => {
    expect(redact("the wei paid", { parties: [party("COMPLAINANT", "Wei Wanjiku")] }).text).toBe("the [COMPLAINANT_1] paid");
  });

  it("one letter is never a name by itself (an initial next to a name part is still caught)", () => {
    const j = [party("COMPLAINANT", "J Kamau")];
    expect(redact("plan A and J", { parties: j }).text).toBe("plan A and J");
    expect(redact("J. Kamau paid", { parties: j }).text).toBe("[COMPLAINANT_1] paid");
  });
});

describe("e-mail addresses: time and length", () => {
  const timeOf = (text: string): number => {
    const start = performance.now();
    redact(text);
    return performance.now() - start;
  };

  it.each([
    ["letters", "a".repeat(20000)],
    ["local-part characters", "a.".repeat(10000)],
    ["dashes", "a-".repeat(10000)],
    ["digits", "1".repeat(20000)],
    ["at signs", "a@".repeat(10000)],
    ["an address with no end", `${"a".repeat(10000)}@${"b".repeat(10000)}`],
    ["dots after the at sign", `x@${"b.".repeat(10000)}`],
  ])("20,000 characters of %s do not take long", (_label, text) => {
    expect(timeOf(text)).toBeLessThan(400);
  });

  it("an ordinary address is still found", () => {
    expect(redact("write to john.doe+acc@example.co.ke today").text).toBe("write to [EMAIL_1] today");
    expect(redact("a@b.co").text).toBe("[EMAIL_1]");
    expect(redact("JOHN@EXAMPLE.COM and john@example.com").text).toBe("[EMAIL_1] and [EMAIL_1]");
  });

  it("an address with a very long local part is redacted whole, not cut", () => {
    const local = "x".repeat(100);
    expect(redact(`${local}@example.com`).text).toBe("[EMAIL_1]");
    expect(redact(`mail ${local}@example.com now`).text).toBe("mail [EMAIL_1] now");
  });

  it("the end of a sentence is not taken into the address", () => {
    expect(redact("Email john@example.com.").text).toBe("Email [EMAIL_1].");
  });

  it("an address spanning only the allowed lengths is one span", () => {
    const spans = piiSpans(`${"y".repeat(64)}@${"d".repeat(60)}.org`);
    expect(spans).toHaveLength(1);
    expect(spans[0].kind).toBe("EMAIL");
  });
});
