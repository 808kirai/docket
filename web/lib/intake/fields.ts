// Every Help Form field id, in one place. Mirrors docs/help-form-fields.md field for field, plus the
// app's own fields (prefixed app_), which are kept apart from the form's JSON.
// The type of every field is an explicit literal below, so the compiler checks that each id has one.

import type { RespondentType } from "../rules/types";

export type FieldType = "text" | "date" | "money" | "bool" | "enum" | "checkbox";

export const FIELD_TYPE = {
  s1_1a_surname: "text",
  s1_1a_first_name: "text",
  s1_1a_other_name: "text",
  s1_1b_title: "enum",
  s1_1c_id_number: "text",
  s2_postal_address: "text",
  s3_physical_address: "text",
  s3_town: "text",
  s3_county: "text",
  s3_sub_county: "text",
  s3_division: "text",
  s3_location: "text",
  s3_sub_location: "text",
  s4_phone_mobile: "text",
  s4_phone_office: "text",
  s4_phone_home: "text",
  s5_email: "text",
  s6_on_behalf: "bool",
  s7a_other_person_name_address: "text",
  s7b_reason_on_behalf: "text",
  s7c_authorised: "bool",
  s8_advocate_surname: "text",
  s8_advocate_first_name: "text",
  s8_advocate_other_name: "text",
  s8a_firm_name: "text",
  s8b_firm_size: "enum",
  s8c_postal_address: "text",
  s8c_postcode: "text",
  s8d_town: "text",
  s8e_building: "text",
  s8e_street: "text",
  s8e_town: "text",
  s8f_phone_office: "text",
  s8f_phone_mobile: "text",
  s8g_email: "text",
  s9_relationship: "enum",
  s9_relationship_other: "text",
  s10_first_contact: "date",
  s10_last_contact: "date",
  s11a_raised_in_writing: "bool",
  s11a_i_raised_with_whom: "text",
  s11a_ii_correspondence: "enum",
  s11a_iii_why_not_in_writing: "text",
  s11a_iv_advocate_file_ref: "text",
  s11b_first_raised_date: "date",
  s11c_advocate_ceased: "bool",
  s11d_last_contact_detail: "text",
  s11e_fee_note_received: "bool",
  s11f_written_fee_agreement: "bool",
  s11g_fee_understanding: "text",
  s11h_paid_any_fee: "bool",
  s11h_i_amount_paid: "money",
  s11h_ii_receipts_issued: "bool",
  s11i_court_case_for_fees: "enum",
  s11i_proceedings_start_date: "date",
  s12_new_advocate: "bool",
  s12a_new_name: "text",
  s12b_new_firm: "text",
  s12c_postal_address: "text",
  s12c_physical_address: "text",
  s12c_phone_office: "text",
  s12c_phone_mobile: "text",
  s12c_email: "text",
  s13_new_instructed_date: "date",
  s14_contact_new_advocate: "bool",
  s15a_legal_work: "text",
  s15b_work_status: "text",
  s15c_suit_particulars: "text",
  s16_deceased_name: "text",
  s17_date_of_death: "date",
  s18_representatives: "text",
  s19_beneficiary: "bool",
  s20_other_beneficiaries: "text",
  s21a_injured_names: "text",
  s21b_insured_defendant: "text",
  s21c_insurer: "text",
  s21d_policy_number: "text",
  s21e_claim_number: "text",
  s21f_compensation_awarded: "money",
  s21g_amount_paid_to_you: "money",
  s22_complaint: "text",
  s23_documents_returned: "text",
  s23_better_communication: "checkbox",
  s23_better_service: "checkbox",
  s23_apology: "checkbox",
  s23_resolve_fees: "checkbox",
  s23_resolve_dispute: "checkbox",
  s23_other: "text",
  decl_signed: "bool",
  decl_date: "date",
  app_civil_suit_filed: "bool",
  app_civil_suit_case_number: "text",
  app_civil_suit_status: "enum",
  app_events_date: "date",
  app_estate_or_accident: "bool",
  app_out_of_scope_respondent: "bool",
  app_respondent_type: "enum",
  app_consent_given: "bool",
  app_s7a_name: "text",
  app_s7a_address: "text",
} as const satisfies Record<string, FieldType>;

export type FieldId = keyof typeof FIELD_TYPE;
export const FIELD_IDS = Object.keys(FIELD_TYPE) as FieldId[];
export const FORM_FIELDS = FIELD_IDS.filter((id) => !id.startsWith("app_"));
export const APP_FIELDS = FIELD_IDS.filter((id) => id.startsWith("app_"));

/** Fields a person must answer themselves: "unknown" is not accepted for these. */
export const NO_UNKNOWN: readonly FieldId[] = ["app_consent_given", "decl_signed"];

export const UNKNOWN = "unknown" as const;

export const TITLES = ["Mr", "Mrs", "Miss", "Other", UNKNOWN] as const;
export const FIRM_SIZES = ["sole_practitioner", "2_10", "above_11", UNKNOWN] as const;
export const RELATIONSHIPS = ["client", "former_client", "opposing_party", "opposing_advocate", "other", UNKNOWN] as const;
export const COURT_CASE_FOR_FEES = ["yes", "no", UNKNOWN] as const;
export const CIVIL_SUIT_STATUSES = ["pending", "withdrawn", "decided", UNKNOWN] as const;
export const CORRESPONDENCE = ["enclosed", "not_enclosed", UNKNOWN] as const;
/** Who the complaint is against: exactly the types screenRespondent takes (lib/rules). No new category. */
export const RESPONDENT_CHOICES = [
  "advocate", "firm", "firm_employee", "judge", "magistrate", "court_staff", "state_counsel", UNKNOWN,
] as const satisfies readonly (RespondentType | typeof UNKNOWN)[];
