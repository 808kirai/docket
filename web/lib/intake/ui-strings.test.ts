import { describe, it, expect } from "vitest";
import en from "../i18n/en.json";
import sw from "../i18n/sw.json";
import { FIELD_TYPE } from "./fields";
import type { FieldId } from "./fields";
import { enumOptionsOf, requiredFields } from "./schema";
import type { HelpForm } from "./schema";
import { READBACK_FIELDS } from "./readback";

// Every label the intake page can show exists in both languages. The page builds its keys from the
// field ids and option values, so this checks the same ids the page can ask about.
const ON_BEHALF = ["app_s7a_name", "app_s7a_address"] as const;

// A form with every conditional trigger on, so requiredFields names every question it can ask.
const ALL_TRIGGERS: HelpForm = {
  s6_on_behalf: true,
  s11i_court_case_for_fees: "yes",
  s11h_paid_any_fee: true,
  s12_new_advocate: true,
  app_estate_or_accident: true,
  app_civil_suit_filed: true,
};

const askable = (): FieldId[] => {
  const ids = [...requiredFields(ALL_TRIGGERS), ...ON_BEHALF, ...READBACK_FIELDS];
  return [...new Set(ids)];
};

describe("intake page labels", () => {
  it.each([
    ["en", en],
    ["sw", sw],
  ] as const)("%s has a label for every field the page can ask about or read back", (_lang, messages) => {
    for (const id of askable()) {
      expect(messages, `intake.field.${id}`).toHaveProperty(`intake.field.${id}`);
    }
  });

  it.each([
    ["en", en],
    ["sw", sw],
  ] as const)("%s has a label for every enum option the page shows", (_lang, messages) => {
    for (const id of askable()) {
      if (FIELD_TYPE[id] !== "enum") continue;
      for (const option of enumOptionsOf(id)) {
        expect(messages, `intake.option.${option}`).toHaveProperty(`intake.option.${option}`);
      }
    }
  });
});
