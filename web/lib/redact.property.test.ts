import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { redact, restore, placeholdersIn } from "./redact";

// Property tests: plant random values in random text and check none of them comes out.
// All values are generated, so none is a real person's number or name.

const WORDS = [
  "please", "call", "me", "nipigie", "tafadhali", "kesho", "msee", "pesa", "plot", "jana", "thanks",
  "asante", "sawa", "poa", "mambo", "leo", "money", "agreed", "wiki", "ijayo", "the", "of", "and",
  "na", "kwa", "was", "paid", "sold", "alinipa", "hajanipa", "nimeenda", "office", "court", "back",
];
const filler = fc.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 6 }).map((w) => w.join(" "));

const digit = fc.constantFrom(..."0123456789".split(""));
const digits = (min: number, max = min) =>
  fc.array(digit, { minLength: min, maxLength: max }).map((d) => d.join(""));
const upper = fc.constantFrom(..."ABCDEFGHJKLMNPQRSTUVWXYZ".split(""));

const phone = fc
  .tuple(
    fc.constantFrom("0", "+254", "254", "+254 ", "(+254) "),
    fc.constantFrom("7", "1"),
    digits(8),
    fc.constantFrom("", " ", "-", "."),
  )
  .map(([prefix, lead, rest, sep]) => {
    const n = lead + rest;
    return `${prefix}${n.slice(0, 3)}${sep}${n.slice(3, 6)}${sep}${n.slice(6)}`;
  });
const nationalId = digits(7, 8).map((d) => `ID number ${d}`);
const bareId = fc.tuple(digits(7, 8), fc.constantFrom("", "x")).map(([d]) => d);
const kraPin = fc.tuple(fc.constantFrom("A", "P"), digits(9), upper).map(([a, d, z]) => `${a}${d}${z}`);
const account = fc.oneof(digits(9, 16), digits(10).map((d) => `account ${d}`));
const email = fc
  .tuple(fc.array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz0123456789._".split("")), { minLength: 3, maxLength: 12 }), fc.constantFrom("example.com", "example.co.ke", "mail.example.org"))
  .map(([local, domain]) => `${local.join("")}@${domain}`);

const FIRST = ["Wanjiku", "Otieno", "Achieng", "Chebet", "Nyaboke", "Mutua", "Fatuma", "Abdi", "Wafula", "Naserian", "Kiplagat", "Okafor", "Mensah", "Nkosi", "Tesfaye", "Mugisha", "Wairimu", "Zuhura", "Kamau", "Mwangi"];
const LAST = ["Njeri", "Odhiambo", "Akinyi", "Jepkorir", "Moraa", "Musyoka", "Hassan", "Farah", "Simiyu", "Lemaron", "Rotich", "Adeyemi", "Dlamini", "Bekele", "Nakato", "Mburu", "Kibet", "Kimani"];
const name = fc.tuple(fc.constantFrom(...FIRST), fc.constantFrom(...LAST)).map(([a, b]) => `${a} ${b}`);
const titledName = fc
  .tuple(fc.constantFrom("Mr", "Mrs.", "Bw.", "Bi.", "Mzee", "Wakili", "Advocate", "Dr"), fc.constantFrom(...FIRST), fc.constantFrom(...LAST))
  .map(([t, a, b]) => `${t} ${a} ${b}`);

const planted = fc.oneof(
  phone.map((value) => ({ value, secret: value, kind: "phone" })),
  nationalId.map((value) => ({ value, secret: value.replace("ID number ", ""), kind: "id" })),
  bareId.map((value) => ({ value, secret: value, kind: "bare id" })),
  kraPin.map((value) => ({ value, secret: value, kind: "pin" })),
  account.map((value) => ({ value, secret: value.replace("account ", ""), kind: "account" })),
  email.map((value) => ({ value, secret: value, kind: "email" })),
  name.map((value) => ({ value, secret: value, kind: "name" })),
  titledName.map((value) => ({ value, secret: value.split(" ").slice(1).join(" "), kind: "titled name" })),
);

// Digits left in the text once the placeholders (which carry a number, [PHONE_1]) are removed.
const digitsOnly = (s: string) => s.replace(/\[[A-Z_]+_\d+\]/g, "").replace(/\D/g, "");

/** Words and planted values in a random order. */
const document = fc.array(fc.tuple(filler, planted), { minLength: 1, maxLength: 6 }).map((parts) => ({
  text: parts.map(([words, p]) => `${words} ${p.value}`).join(". Then ") + " end",
  items: parts.map(([, p]) => p),
}));

describe("redaction properties", () => {
  it("no planted value is in the output", () => {
    fc.assert(
      fc.property(document, ({ text, items }) => {
        const out = redact(text).text;
        for (const item of items) {
          expect(out, `${item.kind} "${item.secret}" leaked from: ${text}`).not.toContain(item.secret);
        }
        // No run of 6 or more of a planted number's digits survives either (only placeholder numbers do).
        expect(digitsOnly(out).length, `digits left in: ${out}`).toBeLessThan(6);
      }),
      { numRuns: 400 },
    );
  });

  it("restoring the redacted text gives back the original text exactly", () => {
    fc.assert(
      fc.property(document, ({ text }) => {
        const { text: out, map } = redact(text);
        expect(restore(out, map)).toBe(text);
      }),
      { numRuns: 300 },
    );
  });

  it("every placeholder in the output is in the map, and the map holds nothing else", () => {
    fc.assert(
      fc.property(document, ({ text }) => {
        const { text: out, map } = redact(text);
        const used = new Set(placeholdersIn(out));
        expect([...map.keys()].sort()).toEqual([...used].sort());
      }),
      { numRuns: 200 },
    );
  });

  it("the same value always gets the same placeholder", () => {
    fc.assert(
      fc.property(phone, filler, (p, words) => {
        const { text } = redact(`${words} ${p} ${words} ${p}`);
        const found = placeholdersIn(text);
        expect(found).toHaveLength(2);
        expect(found[0]).toBe(found[1]);
      }),
      { numRuns: 100 },
    );
  });

  it("plain lower-case text with no PII is returned unchanged", () => {
    fc.assert(
      fc.property(fc.array(filler, { minLength: 1, maxLength: 8 }), (parts) => {
        const text = parts.join(", ");
        expect(redact(text).text).toBe(text);
      }),
      { numRuns: 200 },
    );
  });

  it("a known party's name never comes out, whatever it is, in any case", () => {
    const part = fc.array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz".split("")), { minLength: 4, maxLength: 9 }).map((c) => c.join(""));
    fc.assert(
      fc.property(part, part, filler, fc.boolean(), (first, last, words, shout) => {
        // The filler words and the placeholder's own letters stay in the output on purpose. A name
        // that is a piece of them ("asan" in the filler "asante") would fail below without any leak,
        // so such names are not generated.
        const stays = `${words} [complainant_1]`;
        fc.pre(!stays.includes(first) && !stays.includes(last));
        const full = `${first} ${last}`;
        const written = shout ? full.toUpperCase() : full;
        const out = redact(`${words} ${written} ${words}`, { parties: [{ role: "COMPLAINANT", names: [full] }] }).text;
        expect(out.toLowerCase()).not.toContain(first);
        expect(out.toLowerCase()).not.toContain(last);
      }),
      { numRuns: 200 },
    );
  });
});
