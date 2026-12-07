// The record: the Help Form's fields (docs/help-form-fields.md) and the app's own. The schema is built
// from FIELD_TYPE (fields.ts), so every field has exactly one type and the same type everywhere.
// Each field is filled or explicitly "unknown", except the consent and the declaration signature.
// The assistant may suggest text; it never sets an amount, a date, a status or a rule outcome.
// Money is integer cents, parsed from what the person typed.
import { z } from "zod";
import {
  COURT_CASE_FOR_FEES, CORRESPONDENCE, CIVIL_SUIT_STATUSES, FIELD_IDS, FIELD_TYPE, FIRM_SIZES, NO_UNKNOWN,
  RELATIONSHIPS, TITLES, UNKNOWN,
} from "./fields";
import type { FieldId } from "./fields";

const MAX_CENTS = 10_000_000_000_000; // KES 100 billion: far above any complaint, well inside safe integers

/** Money in integer cents from what a person typed. Accepts "45,000", "KSh 45,000.50", "600,000/=".
 *  Commas must split the number into proper groups of three: "1,00" and "1,2,3" are refused. */
export function parseKesToCents(text: string): number | null {
  const cleaned = text.trim().replace(/^(kes|ksh|sh)\.?\s*/i, "").replace(/\/=$/, "").trim();
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) return null;
  const whole = Number(m[1].replace(/,/g, ""));
  const cents = whole * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : null;
}

/** A calendar date written YYYY-MM-DD, or null. */
export function parseIsoDate(text: string): string | null {
  const t = text.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === t ? t : null;
}

const ENUM_OPTIONS: Partial<Record<FieldId, readonly string[]>> = {
  s1_1b_title: TITLES,
  s8b_firm_size: FIRM_SIZES,
  s9_relationship: RELATIONSHIPS,
  s11a_ii_correspondence: CORRESPONDENCE,
  s11i_court_case_for_fees: COURT_CASE_FOR_FEES,
  app_civil_suit_status: CIVIL_SUIT_STATUSES,
};

/** The options of an enum field, for the form's drop-down. Empty for any other field. */
export function enumOptionsOf(id: FieldId): readonly string[] {
  return ENUM_OPTIONS[id] ?? [];
}

const text = z.string().trim().min(1).max(500);
const date = z.string().refine((d) => parseIsoDate(d) !== null, "YYYY-MM-DD");
const money = z.number().int().nonnegative().max(MAX_CENTS);

/** The schema for one field: its type, plus "unknown" unless a person must answer it themselves. */
function schemaFor(id: FieldId): z.ZodType {
  const base = ((): z.ZodType => {
    switch (FIELD_TYPE[id]) {
      case "text": return text;
      case "date": return date;
      case "money": return money;
      case "bool":
      case "checkbox": return z.boolean();
      case "enum": return z.enum(ENUM_OPTIONS[id] as [string, ...string[]]);
    }
  })();
  return NO_UNKNOWN.includes(id) ? base.optional() : z.union([base, z.literal(UNKNOWN)]).optional();
}

/** Every field optional while intake runs. Built from FIELD_TYPE, so the types cannot drift apart. */
export const helpFormSchema = z.object(
  Object.fromEntries(FIELD_IDS.map((id) => [id, schemaFor(id)])) as Record<FieldId, z.ZodType>,
) as unknown as z.ZodType<HelpForm>;

export type HelpForm = Partial<Record<FieldId, string | number | boolean>>;

/** The form field 7(a) is the join of the two app questions: name, then address. */
export function formS7a(form: HelpForm): string | undefined {
  const name = form.app_s7a_name, address = form.app_s7a_address;
  if (name === undefined || address === undefined) return undefined;
  if (name === UNKNOWN || address === UNKNOWN) return UNKNOWN;
  return `${name}, ${address}`;
}

/** Fields intake must have before it can finish. Each conditional one is named with its trigger. */
export function requiredFields(form: HelpForm): FieldId[] {
  const needed: FieldId[] = [
    "s1_1a_surname", "s1_1c_id_number", "s6_on_behalf", "s8_advocate_surname", "s9_relationship",
    "s11h_paid_any_fee", "s11i_court_case_for_fees", "s15a_legal_work", "s22_complaint",
    "app_civil_suit_filed", "app_events_date", "app_consent_given",
  ];
  if (form.s6_on_behalf === true) needed.push("s7c_authorised"); // R18
  if (form.s11i_court_case_for_fees === "yes") needed.push("s11i_proceedings_start_date"); // R23
  if (form.s11h_paid_any_fee === true) needed.push("s11h_i_amount_paid");
  if (form.s12_new_advocate === true) needed.push("s12a_new_name", "s13_new_instructed_date");
  if (form.app_estate_or_accident === true) needed.push("s16_deceased_name", "s17_date_of_death");
  if (form.app_civil_suit_filed === true) needed.push("app_civil_suit_case_number", "app_civil_suit_status");
  return needed;
}

export function missingFields(form: HelpForm): FieldId[] {
  return requiredFields(form).filter((id) => form[id] === undefined);
}
