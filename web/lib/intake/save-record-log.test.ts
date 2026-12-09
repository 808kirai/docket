// A save refused for a missing or invalid INTAKE_ID_KEY is logged by the name of the setting only, and the ID number
// never reaches the log.
import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareRecord } from "./save-record";
import { readbackKey } from "./readback";
import type { HelpForm } from "./schema";

const ID_NUMBER = "12345678";
const complete = (): HelpForm => ({
  app_consent_given: true,
  decl_signed: true,
  decl_date: "2026-12-07",
  s1_1a_first_name: "Wanjiru",
  s1_1a_surname: "Kamau",
  s1_1c_id_number: ID_NUMBER,
  s4_phone_mobile: "0700 000 000",
  s3_county: "Nakuru",
  s6_on_behalf: false,
  s8_advocate_surname: "Otieno",
  s9_relationship: "client",
  s11h_paid_any_fee: false,
  s11i_court_case_for_fees: "no",
  s15a_legal_work: "conveyancing",
  s22_complaint: "unknown",
  app_civil_suit_filed: false,
  app_events_date: "2026-01-05",
  app_estate_or_accident: false,
});

afterEach(() => vi.restoreAllMocks());

describe("a save refused for the ID key", () => {
  it("is logged by the setting's name, not its value, and the ID number is not logged", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const form = complete();
    const result = prepareRecord(form, readbackKey(form), "en", {});
    expect(result).toEqual({ ok: false, why: "not_configured" });
    const text = log.mock.calls.map((args) => args.join(" ")).join("\n");
    expect(text).toContain("INTAKE_ID_KEY");
    expect(text).not.toContain(ID_NUMBER);
  });

  it("an invalid key (not 32 bytes) is refused the same way", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const form = complete();
    const bad = { INTAKE_ID_KEY: Buffer.alloc(16, 3).toString("base64") };
    expect(prepareRecord(form, readbackKey(form), "en", bad)).toEqual({ ok: false, why: "not_configured" });
    expect(log).toHaveBeenCalledTimes(1);
  });
});
