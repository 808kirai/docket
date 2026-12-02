// Read-back: names, amounts and dates are read back to the person before anything is saved.
// A change to any of them means the person must confirm again. The list is every date and money
// field, plus the name fields, taken from FIELD_TYPE. Money is formatted with integer arithmetic
// only: no floats (CLAUDE.md).
import type { HelpForm } from "./schema";
import { FIELD_IDS, FIELD_TYPE, UNKNOWN } from "./fields";
import type { FieldId } from "./fields";

/** Fields that hold a person's or a party's name, read back like dates and amounts. */
export const NAME_FIELDS: readonly FieldId[] = [
  "s1_1a_surname", "s1_1a_first_name", "s1_1a_other_name", "s7a_other_person_name_address",
  "s8_advocate_surname", "s8_advocate_first_name", "s8_advocate_other_name", "s12a_new_name", "s16_deceased_name",
];

export const READBACK_FIELDS: readonly FieldId[] = FIELD_IDS.filter(
  (id) => FIELD_TYPE[id] === "date" || FIELD_TYPE[id] === "money" || NAME_FIELDS.includes(id),
);

export interface ReadbackLine {
  field: FieldId;
  shown: string;
}

/** Integer cents as "KES 45,000.00", with integer arithmetic only. */
export function formatKesCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError("Invalid amount in cents");
  const whole = Math.trunc(cents / 100);
  const frac = cents % 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `KES ${grouped}.${String(frac).padStart(2, "0")}`;
}

/** What to read back, in the order the form asks. Unknown values are read back as "unknown". */
export function readbackLines(form: HelpForm): ReadbackLine[] {
  return READBACK_FIELDS.filter((f) => form[f] !== undefined).map((field) => {
    const value = form[field];
    const shown =
      value === UNKNOWN
        ? UNKNOWN
        : FIELD_TYPE[field] === "money" && typeof value === "number"
          ? formatKesCents(value)
          : String(value);
    return { field, shown };
  });
}

/** A fingerprint of exactly what was read back. Confirmation is valid only for this fingerprint. */
export function readbackKey(form: HelpForm): string {
  return JSON.stringify(READBACK_FIELDS.map((f) => [f, form[f] ?? null]));
}

/** True when the person confirmed exactly the lines now on the form. */
export function isConfirmed(form: HelpForm, confirmedKey: string | null): boolean {
  return confirmedKey !== null && confirmedKey === readbackKey(form);
}
