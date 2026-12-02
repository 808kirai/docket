// The Help Form record, checked. Plan M1: every field is filled or explicitly "unknown". The
// assistant may suggest text; it never sets an amount, a date, a status or a rule outcome.
import { z } from "zod";
import { CIVIL_SUIT_STATUSES, FIELD_IDS, RESPONDENT_TYPES, UNKNOWN } from "./fields";
import type { FieldId } from "./fields";

/** Money in integer cents. Parsed from what the person typed, never computed by a model. */
export function parseKesToCents(text: string): number | null {
  const cleaned = text.replace(/^\s*(kes|ksh|sh)\.?\s*/i, "").replace(/\/=\s*$/, "").replace(/,/g, "").trim();
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** A calendar date written YYYY-MM-DD, or null. */
export function parseIsoDate(text: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === text.trim() ? text.trim() : null;
}

const text = z.string().trim().min(1).max(500);
const unknownOr = <T extends z.ZodType>(schema: T) => z.union([schema, z.literal(UNKNOWN)]);

/** The record. Each field is optional while intake runs; `missingFields` says what is still open. */
export const helpFormSchema = z.object({
  complainant_name: unknownOr(text).optional(),
  complainant_phone: unknownOr(text).optional(),
  complainant_id_number: unknownOr(text).optional(),
  acting_for_other: z.boolean().optional(),
  authorisation_letter: unknownOr(z.boolean()).optional(),
  advocate_name: unknownOr(text).optional(),
  advocate_firm: unknownOr(text).optional(),
  respondent_type: z.enum(RESPONDENT_TYPES).optional(),
  events_date: unknownOr(z.string().refine((d) => parseIsoDate(d) !== null, "YYYY-MM-DD")).optional(),
  amount_cents: unknownOr(z.number().int().nonnegative().safe()).optional(),
  civil_suit_filed: unknownOr(z.boolean()).optional(),
  civil_suit_case_number: unknownOr(text).optional(),
  civil_suit_status: z.enum(CIVIL_SUIT_STATUSES).optional(),
  summary: unknownOr(text).optional(),
});
export type HelpForm = z.infer<typeof helpFormSchema>;

/** A field the record needs before intake can finish. R18: an authorisation letter is needed only
 *  when someone acts for another person. R07: the civil-suit question is always needed. */
export function requiredFields(form: HelpForm): FieldId[] {
  const needed: FieldId[] = [
    "complainant_name", "complainant_phone", "complainant_id_number", "acting_for_other",
    "advocate_name", "respondent_type", "events_date", "amount_cents", "civil_suit_filed", "summary",
  ];
  if (form.acting_for_other === true) needed.push("authorisation_letter");
  if (form.civil_suit_filed === true) needed.push("civil_suit_case_number", "civil_suit_status");
  return needed;
}

export function missingFields(form: HelpForm): FieldId[] {
  return requiredFields(form).filter((id) => form[id] === undefined);
}

export { FIELD_IDS };
