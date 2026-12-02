// The record: the Help Form's fields (docs/help-form-fields.md) and the app's own. Each field is
// filled or explicitly "unknown". The assistant may suggest text; it never sets an amount, a date,
// a status or a rule outcome. Money is integer cents, parsed from what the person typed.
import { z } from "zod";
import {
  CIVIL_SUIT_STATUSES, COURT_CASE_FOR_FEES, CORRESPONDENCE, FIRM_SIZES, RELATIONSHIPS, TITLES, UNKNOWN,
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

const text = z.string().trim().min(1).max(500);
const date = z.string().refine((d) => parseIsoDate(d) !== null, "YYYY-MM-DD");
const money = z.number().int().nonnegative().max(MAX_CENTS);
const u = <T extends z.ZodType>(schema: T) => z.union([schema, z.literal(UNKNOWN)]);

/** Every field optional while intake runs. `missingFields` says what is still open. */
export const helpFormSchema = z.object({
  s1_1a_surname: u(text).optional(),
  s1_1a_first_name: u(text).optional(),
  s1_1a_other_name: u(text).optional(),
  s1_1b_title: z.enum(TITLES).optional(),
  s1_1c_id_number: u(text).optional(),
  s2_postal_address: u(text).optional(),
  s3_physical_address: u(text).optional(),
  s3_town: u(text).optional(),
  s3_county: u(text).optional(),
  s3_sub_county: u(text).optional(),
  s3_division: u(text).optional(),
  s3_location: u(text).optional(),
  s3_sub_location: u(text).optional(),
  s4_phone_mobile: u(text).optional(),
  s4_phone_office: u(text).optional(),
  s4_phone_home: u(text).optional(),
  s5_email: u(text).optional(),
  s6_on_behalf: z.boolean().optional(),
  s7a_other_person_name_address: u(text).optional(),
  s7b_reason_on_behalf: u(text).optional(),
  s7c_authorised: u(z.boolean()).optional(),
  s8_advocate_surname: u(text).optional(),
  s8_advocate_first_name: u(text).optional(),
  s8_advocate_other_name: u(text).optional(),
  s8a_firm_name: u(text).optional(),
  s8b_firm_size: z.enum(FIRM_SIZES).optional(),
  s8c_postal_address: u(text).optional(),
  s8c_postcode: u(text).optional(),
  s8d_town: u(text).optional(),
  s8e_building: u(text).optional(),
  s8e_street: u(text).optional(),
  s8e_town: u(text).optional(),
  s8f_phone_office: u(text).optional(),
  s8f_phone_mobile: u(text).optional(),
  s8g_email: u(text).optional(),
  s9_relationship: z.enum(RELATIONSHIPS).optional(),
  s9_relationship_other: u(text).optional(),
  s10_first_contact: u(date).optional(),
  s10_last_contact: u(date).optional(),
  s11a_raised_in_writing: z.boolean().optional(),
  s11a_i_raised_with_whom: u(text).optional(),
  s11a_ii_correspondence: z.enum(CORRESPONDENCE).optional(),
  s11a_iii_why_not_in_writing: u(text).optional(),
  s11a_iv_advocate_file_ref: u(text).optional(),
  s11b_first_raised_date: u(date).optional(),
  s11c_advocate_ceased: z.boolean().optional(),
  s11d_last_contact_detail: u(text).optional(),
  s11e_fee_note_received: z.boolean().optional(),
  s11f_written_fee_agreement: z.boolean().optional(),
  s11g_fee_understanding: u(text).optional(),
  s11h_paid_any_fee: z.boolean().optional(),
  s11h_i_amount_paid: u(money).optional(),
  s11h_ii_receipts_issued: z.boolean().optional(),
  s11i_court_case_for_fees: z.enum(COURT_CASE_FOR_FEES).optional(),
  s11i_proceedings_start_date: u(date).optional(),
  s12_new_advocate: z.boolean().optional(),
  s12a_new_name: u(text).optional(),
  s12b_new_firm: u(text).optional(),
  s12c_postal_address: u(text).optional(),
  s12c_physical_address: u(text).optional(),
  s12c_phone_office: u(text).optional(),
  s12c_phone_mobile: u(text).optional(),
  s12c_email: u(text).optional(),
  s13_new_instructed_date: u(date).optional(),
  s14_contact_new_advocate: z.boolean().optional(),
  s15a_legal_work: u(text).optional(),
  s15b_work_status: u(text).optional(),
  s15c_suit_particulars: u(text).optional(),
  s16_deceased_name: u(text).optional(),
  s17_date_of_death: u(date).optional(),
  s18_representatives: u(text).optional(),
  s19_beneficiary: z.boolean().optional(),
  s20_other_beneficiaries: u(text).optional(),
  s21a_injured_names: u(text).optional(),
  s21b_insured_defendant: u(text).optional(),
  s21c_insurer: u(text).optional(),
  s21d_policy_number: u(text).optional(),
  s21e_claim_number: u(text).optional(),
  s21f_compensation_awarded: u(money).optional(),
  s21g_amount_paid_to_you: u(money).optional(),
  s22_complaint: u(text).optional(),
  s23_documents_returned: u(text).optional(),
  s23_better_communication: z.boolean().optional(),
  s23_better_service: z.boolean().optional(),
  s23_apology: z.boolean().optional(),
  s23_resolve_fees: z.boolean().optional(),
  s23_resolve_dispute: z.boolean().optional(),
  s23_other: u(text).optional(),
  decl_signed: z.boolean().optional(),
  decl_date: u(date).optional(),
  // App fields: not on the form, kept apart from the form's JSON.
  app_civil_suit_filed: u(z.boolean()).optional(), // R07: the complainant's civil suit against the advocate over the same funds
  app_civil_suit_case_number: u(text).optional(),
  app_civil_suit_status: z.enum(CIVIL_SUIT_STATUSES).optional(),
  app_events_date: u(date).optional(), // R19: recorded, never used to flag a complaint for its age
  app_estate_or_accident: z.boolean().optional(), // opens Section 4
  app_out_of_scope_respondent: z.boolean().optional(), // R14: a suggestion an officer confirms
  app_consent_given: z.boolean().optional(),
});
export type HelpForm = z.infer<typeof helpFormSchema>;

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
