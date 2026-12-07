import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { FIELD_IDS, FIELD_TYPE, FORM_FIELDS, APP_FIELDS, NO_UNKNOWN, UNKNOWN } from "./fields";
import { formS7a, helpFormSchema, missingFields, parseIsoDate, parseKesToCents, requiredFields } from "./schema";
import type { HelpForm } from "./schema";
import { formatKesCents, isConfirmed, readbackKey, readbackLines, READBACK_FIELDS } from "./readback";
import { intakeTurn, partiesOf } from "./turn";
import { MemoryLlmCache } from "../llm-cache";
import { LlmProviderError } from "../llm-providers";
import type { LlmProvider } from "../llm-providers";

// Invented names, numbers and amounts only.

describe("money: integer cents, proper thousands groups only", () => {
  it.each([
    ["45,000", 4_500_000],
    ["KSh 45,000", 4_500_000],
    ["Ksh 1,250.50", 125_050],
    ["600,000/=", 60_000_000],
    ["1,000,000", 100_000_000],
    ["0", 0],
    ["999", 99_900],
  ])("%j is %i cents", (text, cents) => {
    expect(parseKesToCents(text)).toBe(cents);
  });

  it.each(["1,00", "1,2,3", "1,0000", "12,34", ",500", "500,", "1,000.5.5", "", "abc", "-5", "1e3", "45,000.123", "99999999999999999999"])(
    "refuses %j", (text) => expect(parseKesToCents(text)).toBeNull(),
  );

  it("parse and format agree for any amount (property, integer math only)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9_999_999_999 }), fc.integer({ min: 0, max: 99 }), (whole, frac) => {
        const cents = whole * 100 + frac;
        const shown = formatKesCents(cents).replace(/^KES /, "");
        expect(parseKesToCents(shown)).toBe(cents);
        expect(Number.isInteger(cents)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("formats with two decimals and thousands groups", () => {
    expect(formatKesCents(4_500_000)).toBe("KES 45,000.00");
    expect(formatKesCents(125_050)).toBe("KES 1,250.50");
    expect(formatKesCents(7)).toBe("KES 0.07");
  });

  it("refuses an amount that is not a safe whole number of cents", () => {
    expect(() => formatKesCents(10.5)).toThrow(RangeError);
    expect(() => formatKesCents(-1)).toThrow(RangeError);
    expect(() => formatKesCents(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
  });

  it("the schema caps amounts and refuses fractions of a cent", () => {
    expect(helpFormSchema.safeParse({ s11h_i_amount_paid: 4_500_000 }).success).toBe(true);
    expect(helpFormSchema.safeParse({ s11h_i_amount_paid: 10.5 }).success).toBe(false);
    expect(helpFormSchema.safeParse({ s11h_i_amount_paid: -1 }).success).toBe(false);
    expect(helpFormSchema.safeParse({ s11h_i_amount_paid: 10 ** 14 }).success).toBe(false);
  });
});

describe("dates are real calendar days", () => {
  it("accepts a real day and refuses the rest", () => {
    expect(parseIsoDate("2025-03-04")).toBe("2025-03-04");
    expect(parseIsoDate("2025-02-30")).toBeNull();
    expect(parseIsoDate("04/03/2025")).toBeNull();
  });
});

describe("the Help Form field list matches docs/help-form-fields.md", () => {
  const doc = readFileSync(new URL("../../../docs/help-form-fields.md", import.meta.url), "utf8");

  it("every form field id in the code appears in the document, and every id in the document is in the code", () => {
    const inDoc = [...doc.matchAll(/`((?:s\d+|decl)[a-z0-9_]*|app_[a-z0-9_]+)`/g)].map((m) => m[1]);
    expect(new Set(inDoc.filter((id) => !id.startsWith("app_")))).toEqual(new Set(FORM_FIELDS));
    expect(new Set(inDoc.filter((id) => id.startsWith("app_")))).toEqual(new Set(APP_FIELDS));
  });

  it("every field has a type", () => {
    for (const id of FIELD_IDS) expect(FIELD_TYPE[id], id).toBeDefined();
  });

  it("amounts on the form are 11(h)(i), 21(f) and 21(g)", () => {
    const money = FIELD_IDS.filter((id) => FIELD_TYPE[id] === "money");
    expect(money.sort()).toEqual(["s11h_i_amount_paid", "s21f_compensation_awarded", "s21g_amount_paid_to_you"].sort());
  });
});

describe("each field's type agrees with the document and with the schema", () => {
  const doc = readFileSync(new URL("../../../docs/help-form-fields.md", import.meta.url), "utf8");
  // Table rows: | `id` | English | Kiswahili | Type | ... |
  const docTypes = new Map<string, string>();
  for (const line of doc.split("\n")) {
    const m = /^\| `([a-z0-9_]+)` \| [^|]*\| [^|]*\| ([^|]+) \|/.exec(line);
    if (!m) continue;
    const cell = m[2].trim();
    const kind = /^enum/.test(cell) ? "enum" : /^checkbox/.test(cell) ? "checkbox" : /^bool/.test(cell) ? "bool"
      : /^date/.test(cell) ? "date" : /^money/.test(cell) ? "money" : /^text/.test(cell) ? "text" : cell;
    docTypes.set(m[1], kind);
  }

  it("the document has a type for every form field, and it is the one in the code", () => {
    for (const id of FORM_FIELDS) {
      expect(docTypes.has(id), `${id} is missing from the document table`).toBe(true);
      expect(FIELD_TYPE[id], id).toBe(docTypes.get(id));
    }
  });

  it("the schema accepts a value of each field's type, and 'unknown' where a person may not know", () => {
    const sample: Record<string, unknown> = { text: "x", date: "2025-03-04", money: 100, bool: true, checkbox: true, enum: UNKNOWN };
    for (const id of FIELD_IDS) {
      expect(helpFormSchema.safeParse({ [id]: sample[FIELD_TYPE[id]] }).success, `${id} accepts its type`).toBe(true);
      const unknownOk = helpFormSchema.safeParse({ [id]: UNKNOWN }).success;
      expect(unknownOk, `${id} unknown`).toBe(!NO_UNKNOWN.includes(id));
    }
  });

  it("the schema refuses a boolean given as text, and a checkbox given as a number", () => {
    expect(helpFormSchema.safeParse({ s6_on_behalf: "yes" }).success).toBe(false);
    expect(helpFormSchema.safeParse({ s23_apology: 1 }).success).toBe(false);
  });

  it("paid-any-fee is a yes/no answer, not text", () => {
    expect(FIELD_TYPE.s11h_paid_any_fee).toBe("bool");
    expect(FIELD_TYPE.s11a_ii_correspondence).toBe("enum");
    expect(FIELD_TYPE.app_estate_or_accident).toBe("bool");
    expect(FIELD_TYPE.s11d_last_contact_detail).toBe("text");
  });
});

describe("read-back covers every date, every amount and every name", () => {
  it("every date and money field is read back", () => {
    for (const id of FIELD_IDS) {
      if (FIELD_TYPE[id] === "date" || FIELD_TYPE[id] === "money") expect(READBACK_FIELDS, id).toContain(id);
    }
  });

  it("the name fields are read back too", () => {
    for (const id of ["s1_1a_other_name", "s8_advocate_other_name", "s7a_other_person_name_address", "s12a_new_name", "s10_last_contact", "decl_date"] as const) {
      expect(READBACK_FIELDS).toContain(id);
    }
  });

  it("changing a name or a date after read-back needs a fresh confirmation", () => {
    const before = { s12a_new_name: "Achieng Otieno" } as HelpForm;
    const after = { s12a_new_name: "Achieng Odhiambo" } as HelpForm;
    expect(readbackKey(before)).not.toBe(readbackKey(after));
    expect(readbackKey({ s10_last_contact: "2025-03-04" })).not.toBe(readbackKey({ s10_last_contact: "2025-03-05" }));
  });
});

describe("the record", () => {
  it("R18: an authorisation letter is needed only when someone acts for another person", () => {
    expect(requiredFields({ s6_on_behalf: false })).not.toContain("s7c_authorised");
    expect(requiredFields({ s6_on_behalf: true })).toContain("s7c_authorised");
  });

  it("R23: the start date of a costs suit is asked only when the advocate has sued (11(i) yes)", () => {
    expect(requiredFields({ s11i_court_case_for_fees: "no" })).not.toContain("s11i_proceedings_start_date");
    expect(requiredFields({ s11i_court_case_for_fees: "yes" })).toContain("s11i_proceedings_start_date");
    expect(requiredFields({ s11i_court_case_for_fees: "unknown" })).not.toContain("s11i_proceedings_start_date");
  });

  it("15(c) is not R07: the civil-suit case number and status are asked only when the complainant's own suit against the advocate is filed", () => {
    expect(requiredFields({ s15c_suit_particulars: "something" as never, app_civil_suit_filed: false })).not.toContain("app_civil_suit_status");
    expect(requiredFields({ app_civil_suit_filed: true })).toEqual(expect.arrayContaining(["app_civil_suit_case_number", "app_civil_suit_status"]));
  });

  it("R19: the events date is an app field, and no field flags a complaint for its age", () => {
    expect(APP_FIELDS).toContain("app_events_date");
    expect(FIELD_IDS.some((f) => /age|limit|expire|overdue/.test(f))).toBe(false);
  });

  it("'unknown' is allowed, a blank is not filled", () => {
    expect(helpFormSchema.safeParse({ s8a_firm_name: "unknown" }).success).toBe(true);
    expect(helpFormSchema.safeParse({ s8a_firm_name: "" }).success).toBe(false);
    expect(missingFields({ s8_advocate_surname: "unknown" })).not.toContain("s8_advocate_surname");
    expect(missingFields({})).toContain("s8_advocate_surname");
  });

  it("the record's required list is always made of field ids", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.constantFrom("yes", "no", "unknown" as const), (onBehalf, suit, court) => {
        for (const id of requiredFields({ s6_on_behalf: onBehalf, app_civil_suit_filed: suit, s11i_court_case_for_fees: court })) {
          expect(FIELD_IDS).toContain(id);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe("read-back", () => {
  const form = { s1_1a_surname: "Kamau", s11h_i_amount_paid: 4_500_000, s10_first_contact: "2025-03-04" as const };

  it("reads back names, amounts and dates", () => {
    // In the order the form asks: the name first, then the date, then the amount.
    expect(readbackLines(form)).toEqual([
      { field: "s1_1a_surname", shown: "Kamau" },
      { field: "s10_first_contact", shown: "2025-03-04" },
      { field: "s11h_i_amount_paid", shown: "KES 45,000.00" },
    ]);
  });

  it("a confirmation holds only for the exact values read back (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000_000_000 }), fc.integer({ min: 1, max: 10_000_000_000 }), (a, b) => {
        fc.pre(a !== b);
        const key = readbackKey({ s11h_i_amount_paid: a });
        expect(isConfirmed({ s11h_i_amount_paid: a }, key)).toBe(true);
        expect(isConfirmed({ s11h_i_amount_paid: b }, key)).toBe(false);
        expect(isConfirmed({ s11h_i_amount_paid: a }, null)).toBe(false);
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

  it("returns the reply, the next field and suggestions", async () => {
    const { provider } = fake({
      reply: "Asante. Nani ni wakili wako?",
      next_field: "s8_advocate_surname",
      suggestions: [{ field: "s1_1a_surname", value: "Kamau" }],
    });
    const r = await intakeTurn({ scope: "case-1", form: {}, personText: "Naitwa Wanjiku Kamau" }, deps(provider));
    expect(r).toMatchObject({ ok: true, output: { nextField: "s8_advocate_surname", suggestions: [{ field: "s1_1a_surname", value: "Kamau" }] } });
  });

  it("a suggestion for an amount or a date is dropped, never saved", async () => {
    const { provider } = fake({
      reply: "ok",
      next_field: null,
      suggestions: [{ field: "s11h_i_amount_paid", value: "1" }, { field: "s10_first_contact", value: "2025-01-01" }],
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

describe("the form's own names reach the redactor", () => {
  it("a lower-case party name in the person's text never reaches the provider", async () => {
    const seen: string[] = [];
    const provider: LlmProvider = {
      name: "fake",
      model: "fake-1",
      async generate(request) {
        seen.push(request.user);
        return JSON.stringify({ reply: "ok", next_field: null, suggestions: [] });
      },
    };
    // Invented names that the redactor's own lists do not know: only the form's parties can catch them.
    const form: HelpForm = { s1_1a_first_name: "Zqxwv", s1_1a_surname: "Lumbari", s8_advocate_surname: "Bimbaqo" };
    const r = await intakeTurn({ scope: "case-1", form, personText: "my name is zqxwv lumbari and the advocate bimbaqo did not reply" }, { provider, cache: new MemoryLlmCache() });
    expect(r.ok).toBe(true);
    const sent = seen.join("\n").toLowerCase();
    expect(sent).not.toContain("zqxwv");
    expect(sent).not.toContain("lumbari");
    expect(sent).not.toContain("bimbaqo");
  });

  it("an unknown name is not passed as a party", () => {
    expect(partiesOf({ s1_1a_surname: "unknown" })).toEqual([]);
    expect(partiesOf({ s12a_new_name: "Achieng Otieno" })).toEqual([{ role: "ADVOCATE", names: ["Achieng Otieno"] }]);
  });
});

describe("7(a) is asked as a name and an address, and only the name is a party", () => {
  it("the form field is the name then the address", () => {
    expect(formS7a({ app_s7a_name: "Esther Muthoni", app_s7a_address: "P.O. Box 123, Nairobi" })).toBe("Esther Muthoni, P.O. Box 123, Nairobi");
    expect(formS7a({ app_s7a_name: "Esther Muthoni" })).toBeUndefined();
    expect(formS7a({ app_s7a_name: "unknown", app_s7a_address: "Nairobi" })).toBe("unknown");
  });

  it("the name is passed as a party, the address is not", () => {
    const parties = partiesOf({ app_s7a_name: "Esther Muthoni", app_s7a_address: "Kitengela Road" });
    expect(parties).toEqual([{ role: "COMPLAINANT", names: ["Esther Muthoni"] }]);
    expect(JSON.stringify(parties)).not.toContain("Kitengela");
  });
});
