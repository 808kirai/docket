// Read-back: names, amounts and dates are read back to the person before anything is saved.
// A change to any of them means the person must confirm again. Money is formatted with integer
// arithmetic only: no floats (CLAUDE.md).
import type { HelpForm } from "./schema";
import { UNKNOWN } from "./fields";

export type ReadbackField =
  | "s1_1a_surname" | "s1_1a_first_name" | "s8_advocate_surname" | "s8_advocate_first_name"
  | "s11h_i_amount_paid" | "s21f_compensation_awarded" | "s21g_amount_paid_to_you"
  | "s10_first_contact" | "s11b_first_raised_date" | "s13_new_instructed_date" | "s17_date_of_death"
  | "s11i_proceedings_start_date" | "app_events_date";

export interface ReadbackLine {
  field: ReadbackField;
  shown: string;
}

const MONEY_FIELDS: ReadonlySet<ReadbackField> = new Set(["s11h_i_amount_paid", "s21f_compensation_awarded", "s21g_amount_paid_to_you"]);
const READBACK_FIELDS: ReadbackField[] = [
  "s1_1a_surname", "s1_1a_first_name", "s8_advocate_surname", "s8_advocate_first_name",
  "s11h_i_amount_paid", "s21f_compensation_awarded", "s21g_amount_paid_to_you",
  "s10_first_contact", "s11b_first_raised_date", "s13_new_instructed_date", "s17_date_of_death",
  "s11i_proceedings_start_date", "app_events_date",
];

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
        : MONEY_FIELDS.has(field) && typeof value === "number"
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
