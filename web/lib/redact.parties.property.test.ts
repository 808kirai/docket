import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { redact, restore } from "./redact";
import type { Party } from "./redact";

// The names a lone-name gap cannot be closed by code are protected another way: the caller passes
// the people of the case (from the Help Form) as `parties`, and every part of those names is
// redacted wherever it appears, whether or not it is in any list. This is that path's own
// property test: random names no list contains, written in many ways.

const letters = "abcdefghijklmnopqrstuvwxyz".split("");
const part = fc
  .array(fc.constantFrom(...letters), { minLength: 4, maxLength: 9 })
  .map((c) => c.join(""));
const fullName = fc.array(part, { minLength: 2, maxLength: 3 });
const filler = fc.constantFrom("nilimpa", "kesho", "the money", "alisema", "and then", "jana", "wrote");

const title = (s: string) => s[0].toUpperCase() + s.slice(1);
const complainant = (names: string[]): Party => ({ role: "COMPLAINANT", names: [names.join(" ")] });

// Words of the text and the placeholder's own letters stay in the output on purpose. A random name
// part that is a piece of them (a name "asan" next to the word "asante") is not a leak and would
// fail an exact comparison or a "does not contain" check for no reason, so such names are not
// generated. Call it with the text the property builds around the name.
const clashes = (staysInText: string, parts: readonly string[]) => parts.some((p) => staysInText.includes(p));

describe("known parties: every part of a name, however it is written", () => {
  const WRITTEN: [string, (parts: string[]) => string][] = [
    ["lower case", (p) => p.join(" ")],
    ["UPPER CASE", (p) => p.join(" ").toUpperCase()],
    ["Title Case", (p) => p.map(title).join(" ")],
    ["one part alone", (p) => p[p.length - 1]],
    ["the first part alone, in capitals", (p) => p[0].toUpperCase()],
    ["surname, first name", (p) => `${title(p[p.length - 1])}, ${title(p[0])}`],
    ["hyphenated", (p) => p.map(title).join("-")],
    ["with initials", (p) => `${p.slice(0, -1).map((x) => `${x[0].toUpperCase()}.`).join(" ")} ${title(p[p.length - 1])}`],
    ["with an initial and no dot", (p) => `${p[0][0].toUpperCase()} ${title(p[p.length - 1])}`],
  ];

  it.each(WRITTEN)("%s", (_label, write) => {
    fc.assert(
      fc.property(fullName, filler, filler, (parts, before, after) => {
        fc.pre(!clashes(`${before} ${after} [complainant_1]`, parts));
        const out = redact(`${before} ${write(parts)} ${after}`, { parties: [complainant(parts)] }).text;
        for (const p of parts) expect(out.toLowerCase(), `${p} left in: ${out}`).not.toContain(p);
        expect(out).toContain("[COMPLAINANT_1]");
      }),
      { numRuns: 150 },
    );
  });

  it("the whole name with initials becomes exactly one placeholder, with nothing of it left", () => {
    fc.assert(
      fc.property(fullName, (parts) => {
        const initials = parts.slice(0, -1).map((x) => `${x[0].toUpperCase()}.`).join(" ");
        const text = `${initials} ${title(parts[parts.length - 1])}`;
        expect(redact(text, { parties: [complainant(parts)] }).text).toBe("[COMPLAINANT_1]");
      }),
      { numRuns: 150 },
    );
  });

  it.each(["'s", "’s"])("keeps a possessive ending %s and redacts the name before it", (ending) => {
    fc.assert(
      fc.property(fullName, filler, (parts, before) => {
        fc.pre(!clashes(`${before} plot`, parts));
        const written = parts.map(title).join(" ");
        const out = redact(`${before} ${written}${ending} plot`, { parties: [complainant(parts)] }).text;
        expect(out).toBe(`${before} [COMPLAINANT_1]${ending} plot`);
      }),
      { numRuns: 150 },
    );
  });

  it("a part of a name that is also an ordinary word is still redacted, because the case says so", () => {
    const out = redact("grace period for Grace, and faith in Faith", {
      parties: [{ role: "COMPLAINANT", names: ["Grace Faith Wanjiku"] }],
    }).text;
    expect(out.toLowerCase()).not.toContain("grace");
    expect(out.toLowerCase()).not.toContain("faith");
  });

  it("several people keep their own roles and numbers, in any order of appearance", () => {
    fc.assert(
      fc.property(fullName, fullName, fullName, (a, b, c) => {
        fc.pre(new Set([...a, ...b, ...c]).size === a.length + b.length + c.length); // no shared part
        fc.pre(!clashes("paid and", [...a, ...b, ...c]));
        const parties: Party[] = [
          complainant(a),
          { role: "ADVOCATE", names: [b.join(" ")] },
          complainant(c),
        ];
        const text = `${title(c[0])} paid ${title(b[b.length - 1])} and ${title(a[0])}`;
        const out = redact(text, { parties }).text;
        expect(out).toBe("[COMPLAINANT_2] paid [ADVOCATE_1] and [COMPLAINANT_1]");
      }),
      { numRuns: 100 },
    );
  });

  it("restores to the name as the caller wrote it, whichever way it appeared", () => {
    fc.assert(
      fc.property(fullName, (parts) => {
        fc.pre(!clashes("came", parts));
        const caller = parts.map(title).join(" ");
        const { text, map } = redact(`${parts[0]} came`, {
          parties: [{ role: "COMPLAINANT", names: [caller] }],
        });
        expect(restore(text, map)).toBe(`${caller} came`);
      }),
      { numRuns: 100 },
    );
  });
});
