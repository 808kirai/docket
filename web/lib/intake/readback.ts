// Read-back: names, amounts and dates are read back to the person before anything is saved.
// A change to any of them means the person must confirm again.
import type { HelpForm } from "./schema";
import { UNKNOWN } from "./fields";

export interface ReadbackLine {
  field: "complainant_name" | "advocate_name" | "amount_cents" | "events_date";
  shown: string;
}

const READBACK_FIELDS: ReadbackLine["field"][] = ["complainant_name", "advocate_name", "amount_cents", "events_date"];

/** What to read back, in the order the form asks. Unknown values are read back as "unknown". */
export function readbackLines(form: HelpForm): ReadbackLine[] {
  return READBACK_FIELDS.filter((f) => form[f] !== undefined).map((field) => {
    const value = form[field];
    const shown =
      value === UNKNOWN
        ? UNKNOWN
        : field === "amount_cents" && typeof value === "number"
          ? `KES ${(value / 100).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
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
