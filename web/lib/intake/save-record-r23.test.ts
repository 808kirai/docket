// R23: a "yes" to question 11(i) (the advocate has sued for unpaid costs) is flagged for the officer when the complaint
// is saved. The answer and the start date stay in the record. "No" and "I do not know" give no flag, and nothing is
// refused: the save still goes through (R01). Invented names and values only.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { prepareRecord } from "./save-record";
import { readbackKey } from "./readback";
import type { HelpForm } from "./schema";

const KEY_B64 = Buffer.alloc(32, 3).toString("base64");
const ENV = { INTAKE_ID_KEY: KEY_B64 };

const complete = (extra: Partial<HelpForm> = {}): HelpForm => ({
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
  ...extra,
});

function flagsOf(form: HelpForm) {
  const result = prepareRecord(form, readbackKey(form), "en", ENV);
  if (!result.ok || "why" in result) throw new Error("the fixture did not prepare");
  return result.row;
}

describe("R23: the costs suit flag at save", () => {
  it("a yes, with the start date, is flagged, and the answer and the date stay in the record", () => {
    const row = flagsOf(complete({ s11i_court_case_for_fees: "yes", s11i_proceedings_start_date: "2026-03-04" }));
    expect(row.screeningFlags).toContain("R23_COSTS_SUIT");
    expect(row.form.s11i_court_case_for_fees).toBe("yes");
    expect(row.form.s11i_proceedings_start_date).toBe("2026-03-04");
  });

  it("a no, and an I do not know, give no flag, and the record is saved as before", () => {
    for (const answer of ["no", "unknown"] as const) {
      const row = flagsOf(complete({ s11i_court_case_for_fees: answer, s11i_proceedings_start_date: "2026-03-04" }));
      expect(row.screeningFlags).not.toContain("R23_COSTS_SUIT");
      expect(row.form.s11i_court_case_for_fees).toBe(answer);
    }
  });

  it("sits beside the respondent screening: both flags are kept", () => {
    const magistrate = flagsOf(complete({ s11i_court_case_for_fees: "yes", s11i_proceedings_start_date: "2026-03-04", app_respondent_type: "magistrate" }));
    expect(magistrate.screeningFlags).toEqual(["R14_OUT_OF_SCOPE_RESPONDENT", "R23_COSTS_SUIT"]);
    const advocate = flagsOf(complete({ s11i_court_case_for_fees: "yes", s11i_proceedings_start_date: "2026-03-04" }));
    expect(advocate.screeningFlags).toEqual(["R15_VERIFICATION_PENDING", "R23_COSTS_SUIT"]);
  });

  it("raises nothing but the flag: the case is still saved, as an advocate complaint, with no refusal", () => {
    const form = complete({ s11i_court_case_for_fees: "yes", s11i_proceedings_start_date: "2026-03-04" });
    const result = prepareRecord(form, readbackKey(form), "en", ENV);
    expect(result.ok).toBe(true);
  });

  it("the flag follows the answer alone, for any answer and any valid start date (property)", () => {
    const date = fc.date({ min: new Date("2015-01-01T00:00:00Z"), max: new Date("2026-12-01T00:00:00Z"), noInvalidDate: true })
      .map((d) => d.toISOString().slice(0, 10));
    fc.assert(fc.property(fc.constantFrom("yes", "no", "unknown"), date, (answer, startedOn) => {
      const row = flagsOf(complete({ s11i_court_case_for_fees: answer, s11i_proceedings_start_date: startedOn }));
      expect((row.screeningFlags ?? []).includes("R23_COSTS_SUIT")).toBe(answer === "yes");
    }), { numRuns: 100 });
  });
});
