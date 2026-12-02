import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { FIELD_IDS } from "./fields";
import { helpFormSchema, missingFields, parseIsoDate, parseKesToCents, requiredFields } from "./schema";
import { isConfirmed, readbackKey, readbackLines } from "./readback";
import { intakeTurn } from "./turn";
import { MemoryLlmCache } from "../llm-cache";
import { LlmProviderError } from "../llm-providers";
import type { LlmProvider } from "../llm-providers";

// Invented names, numbers and amounts only.

describe("money and dates are parsed, never guessed", () => {
  it.each([
    ["45,000", 4_500_000],
    ["KSh 45,000", 4_500_000],
    ["Ksh 1,250.50", 125_050],
    ["600,000/=", 60_000_000],
    ["0", 0],
  ])("%j is %i cents", (text, cents) => {
    expect(parseKesToCents(text)).toBe(cents);
  });

  it.each(["", "abc", "45,000.123", "-5", "1e3", "12.3.4", "99999999999999999999"])("refuses %j", (text) => {
    expect(parseKesToCents(text)).toBeNull();
  });

  it("the cents are always a whole number (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999_999_999 }), fc.integer({ min: 0, max: 99 }), (whole, frac) => {
        const text = `${whole.toLocaleString("en-US")}.${String(frac).padStart(2, "0")}`;
        expect(parseKesToCents(text)).toBe(whole * 100 + frac);
      }),
      { numRuns: 300 },
    );
  });

  it("dates must be real calendar days", () => {
    expect(parseIsoDate("2025-03-04")).toBe("2025-03-04");
    expect(parseIsoDate("2025-02-30")).toBeNull();
    expect(parseIsoDate("04/03/2025")).toBeNull();
  });
});

describe("the record", () => {
  it("every field id is listed once", () => {
    expect(new Set(FIELD_IDS).size).toBe(FIELD_IDS.length);
  });

  it("R18: an authorisation letter is required only when someone acts for another person", () => {
    expect(requiredFields({ acting_for_other: false })).not.toContain("authorisation_letter");
    expect(requiredFields({ acting_for_other: true })).toContain("authorisation_letter");
  });

  it("R07: the civil-suit case number and status are required only when a suit is filed", () => {
    expect(requiredFields({ civil_suit_filed: false })).not.toContain("civil_suit_status");
    expect(requiredFields({ civil_suit_filed: true })).toEqual(expect.arrayContaining(["civil_suit_case_number", "civil_suit_status"]));
  });

  it("R19: events_date is recorded, and the schema has no field that flags a complaint for its age", () => {
    expect(FIELD_IDS).toContain("events_date");
    expect(FIELD_IDS.some((f) => /age|limit|expire|overdue/.test(f))).toBe(false);
  });

  it("'unknown' is allowed, a blank is not filled", () => {
    expect(helpFormSchema.safeParse({ advocate_firm: "unknown" }).success).toBe(true);
    expect(helpFormSchema.safeParse({ advocate_firm: "" }).success).toBe(false);
    expect(missingFields({ advocate_name: "unknown" })).not.toContain("advocate_name");
    expect(missingFields({})).toContain("advocate_name");
  });

  it("an amount cannot be a fraction of a cent or negative", () => {
    expect(helpFormSchema.safeParse({ amount_cents: 10.5 }).success).toBe(false);
    expect(helpFormSchema.safeParse({ amount_cents: -1 }).success).toBe(false);
    expect(helpFormSchema.safeParse({ amount_cents: 4_500_000 }).success).toBe(true);
  });
});

describe("read-back", () => {
  const form = { complainant_name: "Wanjiku Kamau", amount_cents: 4_500_000, events_date: "2025-03-04" as const };

  it("reads back names, amounts and dates", () => {
    expect(readbackLines(form)).toEqual([
      { field: "complainant_name", shown: "Wanjiku Kamau" },
      { field: "amount_cents", shown: "KES 45,000.00" },
      { field: "events_date", shown: "2025-03-04" },
    ]);
  });

  it("a confirmation holds only for the exact values read back (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000_000_000 }), fc.integer({ min: 1, max: 10_000_000_000 }), (a, b) => {
        fc.pre(a !== b);
        const key = readbackKey({ amount_cents: a });
        expect(isConfirmed({ amount_cents: a }, key)).toBe(true);
        expect(isConfirmed({ amount_cents: b }, key)).toBe(false);
        expect(isConfirmed({ amount_cents: a }, null)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});

describe("one intake turn (fake provider, invented text)", () => {
  const fake = (answer: unknown): { provider: LlmProvider; seen: string[] } => {
    const seen: string[] = [];
    return {
      seen,
      provider: {
        name: "fake",
        model: "fake-1",
        async generate(request) {
          seen.push(request.user + request.system);
          return JSON.stringify(answer);
        },
      },
    };
  };
  const deps = (provider: LlmProvider) => ({ provider, cache: new MemoryLlmCache() });

  it("returns the reply, the next field and suggestions, and nothing else", async () => {
    const { provider } = fake({
      reply: "Asante. Nani ni wakili wako?",
      next_field: "advocate_name",
      suggestions: [{ field: "complainant_name", value: "Wanjiku Kamau" }],
    });
    const r = await intakeTurn({ scope: "case-1", form: {}, personText: "Naitwa Wanjiku Kamau" }, deps(provider));
    expect(r).toMatchObject({ ok: true, output: { nextField: "advocate_name", suggestions: [{ field: "complainant_name", value: "Wanjiku Kamau" }] } });
  });

  it("a suggestion for an amount or a date is dropped, never saved", async () => {
    const { provider } = fake({
      reply: "ok",
      next_field: null,
      suggestions: [{ field: "amount_cents", value: "1" }, { field: "events_date", value: "2025-01-01" }],
    });
    const r = await intakeTurn({ scope: "case-1", form: {}, personText: "x" }, deps(provider));
    expect(r.ok && r.output.suggestions).toEqual([]);
  });

  it("an answer that does not match the schema is refused as needs_human", async () => {
    const { provider } = fake({ reply: "", next_field: "not_a_field", suggestions: [] });
    const r = await intakeTurn({ scope: "case-1", form: {}, personText: "x" }, deps(provider));
    expect(r).toEqual({ ok: false, why: "invalid_output" });
  });

  it("the provider sees the person's text redacted, not the name or the phone", async () => {
    const { provider, seen } = fake({ reply: "ok", next_field: null, suggestions: [] });
    await intakeTurn({ scope: "case-1", form: {}, personText: "Naitwa Wanjiku Kamau, 0712 345 678" }, deps(provider));
    expect(seen.join("\n")).not.toMatch(/Wanjiku|0712 345 678/);
  });

  it("a provider failure comes back as needs_human, not a thrown error", async () => {
    const provider: LlmProvider = {
      name: "fake",
      model: "fake-1",
      async generate() {
        throw new LlmProviderError("network");
      },
    };
    const r = await intakeTurn({ scope: "case-1", form: {}, personText: "x" }, deps(provider));
    expect(r.ok).toBe(false);
  });
});
