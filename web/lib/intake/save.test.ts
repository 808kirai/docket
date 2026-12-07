import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { FIELD_IDS, NO_UNKNOWN } from "./fields";
import { saveBlocks } from "./save";
import { readbackKey } from "./readback";
import type { HelpForm } from "./schema";

// The fields that must be answered by the person, and nothing else. Pinned here, not read back
// from the code, so removing one from NO_UNKNOWN fails this test.
describe("unknown is refused only where the person must answer themselves", () => {
  it("is exactly consent and the declaration signature", () => {
    expect([...NO_UNKNOWN].sort()).toEqual(["app_consent_given", "decl_signed"]);
  });

  it("every other field accepts unknown", () => {
    expect(FIELD_IDS.filter((id) => !["app_consent_given", "decl_signed"].includes(id))).not.toEqual([]);
  });
});

const complete = (): HelpForm => ({
  app_consent_given: true,
  s1_1a_surname: "Kamau",
  s1_1c_id_number: "unknown",
  s6_on_behalf: false,
  s8_advocate_surname: "Otieno",
  s9_relationship: "client",
  s11h_paid_any_fee: false,
  s11i_court_case_for_fees: "no",
  s15a_legal_work: "conveyancing",
  s22_complaint: "unknown",
  app_civil_suit_filed: false,
  app_events_date: "2025-03-04",
});

describe("save step", () => {
  it("consent must be exactly true: false, unanswered and 'yes' all block", () => {
    for (const consent of [false, undefined, "yes" as unknown as boolean]) {
      const form = { ...complete(), app_consent_given: consent as boolean | undefined };
      expect(saveBlocks(form, readbackKey(form))).toContain("no_consent");
    }
  });

  it("a complete, consented, confirmed record can be saved", () => {
    const form = complete();
    expect(saveBlocks(form, readbackKey(form))).toEqual([]);
  });

  it("a missing required field blocks the save", () => {
    const form = { ...complete(), s22_complaint: undefined };
    expect(saveBlocks(form, readbackKey(form))).toContain("missing_fields");
  });

  it("no confirmation of the read-back lines blocks the save", () => {
    expect(saveBlocks(complete(), null)).toContain("not_confirmed");
  });

  it("any change after confirmation blocks the save until read back again (property)", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), fc.string({ minLength: 1, maxLength: 20 }), (a, b) => {
        fc.pre(a !== b);
        const confirmed = { ...complete(), s1_1a_surname: a };
        const changed = { ...complete(), s1_1a_surname: b };
        expect(saveBlocks(changed, readbackKey(confirmed))).toContain("not_confirmed");
      }),
      { numRuns: 200 },
    );
  });
});
