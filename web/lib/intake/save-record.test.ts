import { describe, it, expect } from "vitest";
import { decryptIdNumber, idKey } from "./id-cipher";
import { complainantName, prepareRecord } from "./save-record";
import { readbackKey } from "./readback";
import type { HelpForm } from "./schema";

// Invented names, numbers and amounts only.
const KEY_B64 = Buffer.alloc(32, 3).toString("base64");
const ENV = { INTAKE_ID_KEY: KEY_B64 };

const complete = (): HelpForm => ({
  app_consent_given: true,
  decl_signed: true,
  decl_date: "2026-12-07",
  s1_1a_first_name: "Wanjiru",
  s1_1a_other_name: "Akinyi",
  s1_1a_surname: "Kamau",
  s1_1c_id_number: "12345678",
  s4_phone_mobile: "0700 000 000",
  s3_county: "Nakuru",
  s6_on_behalf: false,
  s8_advocate_surname: "Otieno",
  s8_advocate_first_name: "Juma",
  s9_relationship: "client",
  s11h_paid_any_fee: false,
  s11i_court_case_for_fees: "no",
  s15a_legal_work: "conveyancing",
  s22_complaint: "unknown",
  app_civil_suit_filed: false,
  app_events_date: "2026-01-05",
  app_estate_or_accident: false,
});

const confirmed = (form: HelpForm) => readbackKey(form);

describe("saving a record: checks", () => {
  it("prepares a row for a complete, confirmed, declared record", () => {
    const form = complete();
    const result = prepareRecord(form, confirmed(form), "en", ENV);
    expect(result.ok).toBe(true);
  });

  it("refuses without the declaration: a tick and a date", () => {
    const form = { ...complete(), decl_signed: undefined };
    expect(prepareRecord(form, confirmed(form), "en", ENV)).toEqual({ ok: false, blocks: ["no_declaration"] });
    const noDate = { ...complete(), decl_date: undefined };
    expect(prepareRecord(noDate, confirmed(noDate), "en", ENV)).toEqual({ ok: false, blocks: ["no_declaration"] });
  });

  it("refuses a declaration date that is not a calendar date", () => {
    const form = { ...complete(), decl_date: "2026-02-31" };
    const result = prepareRecord(form, confirmed(form), "en", ENV);
    expect(result).toEqual({ ok: false, blocks: ["no_declaration"] });
  });

  it("refuses without consent, and without the read-back being confirmed", () => {
    const form = { ...complete(), app_consent_given: undefined };
    expect(prepareRecord(form, confirmed(form), "en", ENV)).toMatchObject({ ok: false, blocks: expect.arrayContaining(["no_consent"]) });
    const changed = complete();
    const result = prepareRecord({ ...changed, s1_1a_surname: "Mwangi" }, confirmed(changed), "en", ENV);
    expect(result).toEqual({ ok: false, blocks: ["not_confirmed"] });
  });

  it("says so when the ID key is not configured, rather than storing the plain number", () => {
    const form = complete();
    expect(prepareRecord(form, confirmed(form), "en", {})).toEqual({ ok: false, why: "not_configured" });
  });
});

describe("saving a record: what is stored", () => {
  it("never keeps the ID number in the stored form", () => {
    const form = complete();
    const result = prepareRecord(form, confirmed(form), "en", ENV);
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.form).not.toHaveProperty("s1_1c_id_number");
    expect(JSON.stringify(result.row)).not.toContain("12345678");
  });

  it("stores the ID number encrypted, and it reads back with the key", () => {
    const form = complete();
    const result = prepareRecord(form, confirmed(form), "en", ENV);
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.idEncrypted).toMatch(/^\\x[0-9a-f]+$/);
    expect(decryptIdNumber(result.row.idEncrypted!, idKey(ENV)!)).toBe("12345678");
  });

  it("leaves the ID column empty when the ID is unknown", () => {
    const form = { ...complete(), s1_1c_id_number: "unknown" as const };
    const result = prepareRecord(form, confirmed(form), "en", ENV);
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.idEncrypted).toBeNull();
  });

  it("keeps consent and the declaration in the stored form", () => {
    const form = complete();
    const result = prepareRecord(form, confirmed(form), "sw", ENV);
    if (!result.ok) throw new Error("expected a row");
    expect(result.row.form).toMatchObject({ app_consent_given: true, decl_signed: true, decl_date: "2026-12-07" });
    expect(result.row.language).toBe("sw");
  });

  it("takes the complainant's name, phone and county, and the advocate's name for the case", () => {
    const form = complete();
    const result = prepareRecord(form, confirmed(form), "en", ENV);
    if (!result.ok) throw new Error("expected a row");
    expect(result.row).toMatchObject({
      name: "Wanjiru Akinyi Kamau",
      phone: "0700 000 000",
      county: "Nakuru",
      actingForOther: false,
      respondentName: "Juma Otieno",
    });
  });
});

describe("complainantName", () => {
  it("skips the parts that are unknown or missing", () => {
    expect(complainantName({ s1_1a_surname: "Kamau", s1_1a_first_name: "unknown" })).toBe("Kamau");
    expect(complainantName({})).toBe("");
  });
});
