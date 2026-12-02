// Every Help Form field id, in one place. Mirrors docs/help-form-fields.md field for field, plus the
// app's own fields (prefixed app_), which are kept apart from the form's JSON.
// A mapping to the official form is one edit here.

export const FORM_FIELDS = [
  "s1_1a_surname", "s1_1a_first_name", "s1_1a_other_name", "s1_1b_title", "s1_1c_id_number",
  "s2_postal_address", "s3_physical_address", "s3_town", "s3_county", "s3_sub_county", "s3_division",
  "s3_location", "s3_sub_location", "s4_phone_mobile", "s4_phone_office", "s4_phone_home", "s5_email",
  "s6_on_behalf", "s7a_other_person_name_address", "s7b_reason_on_behalf", "s7c_authorised",
  "s8_advocate_surname", "s8_advocate_first_name", "s8_advocate_other_name", "s8a_firm_name",
  "s8b_firm_size", "s8c_postal_address", "s8c_postcode", "s8d_town", "s8e_building", "s8e_street",
  "s8e_town", "s8f_phone_office", "s8f_phone_mobile", "s8g_email", "s9_relationship",
  "s9_relationship_other", "s10_first_contact", "s10_last_contact", "s11a_raised_in_writing",
  "s11a_i_raised_with_whom", "s11a_ii_correspondence", "s11a_iii_why_not_in_writing",
  "s11a_iv_advocate_file_ref", "s11b_first_raised_date", "s11c_advocate_ceased", "s11d_last_contact_detail",
  "s11e_fee_note_received", "s11f_written_fee_agreement", "s11g_fee_understanding", "s11h_paid_any_fee",
  "s11h_i_amount_paid", "s11h_ii_receipts_issued", "s11i_court_case_for_fees",
  "s11i_proceedings_start_date", "s12_new_advocate", "s12a_new_name", "s12b_new_firm",
  "s12c_postal_address", "s12c_physical_address", "s12c_phone_office", "s12c_phone_mobile", "s12c_email",
  "s13_new_instructed_date", "s14_contact_new_advocate", "s15a_legal_work", "s15b_work_status",
  "s15c_suit_particulars", "s16_deceased_name", "s17_date_of_death", "s18_representatives",
  "s19_beneficiary", "s20_other_beneficiaries", "s21a_injured_names", "s21b_insured_defendant",
  "s21c_insurer", "s21d_policy_number", "s21e_claim_number", "s21f_compensation_awarded",
  "s21g_amount_paid_to_you", "s22_complaint", "s23_documents_returned", "s23_better_communication",
  "s23_better_service", "s23_apology", "s23_resolve_fees", "s23_resolve_dispute", "s23_other",
  "decl_signed", "decl_date",
] as const;

export const APP_FIELDS = [
  "app_civil_suit_filed", "app_civil_suit_case_number", "app_civil_suit_status", "app_events_date",
  "app_estate_or_accident", "app_out_of_scope_respondent", "app_consent_given",
] as const;

export const FIELD_IDS = [...FORM_FIELDS, ...APP_FIELDS] as const;
export type FieldId = (typeof FIELD_IDS)[number];

export type FieldType = "text" | "date" | "money" | "bool" | "enum" | "checkbox";

/** The type of every field, as in docs/help-form-fields.md. */
export const FIELD_TYPE: Record<FieldId, FieldType> = Object.fromEntries(
  FIELD_IDS.map((id) => {
    const type: FieldType =
      /date$|_date|_first_contact|_last_contact|date_of_death/.test(id) ? "date"
      : /_amount_|compensation|paid_to_you|i_amount/.test(id) ? "money"
      : /^s6_|^s7c|^s11a$|^s11a_raised|^s11c|^s11e|^s11f|^s11h$|^s11h_ii|^s12$|^s12_|^s14|^s19|^decl_signed|^s11a_ii|^app_/.test(id) && !/^app_civil_suit_(case|status)|^app_events|^app_estate/.test(id) ? "bool"
      : /^s23_(better|apology|resolve)/.test(id) ? "checkbox"
      : /^s1_1b_title|^s8b|^s9_relationship$|^s11a_ii_|^s11i_court|^app_civil_suit_status/.test(id) ? "enum"
      : "text";
    return [id, type];
  }),
) as Record<FieldId, FieldType>;

export const UNKNOWN = "unknown" as const;

export const TITLES = ["Mr", "Mrs", "Miss", "Other"] as const;
export const FIRM_SIZES = ["sole_practitioner", "2_10", "above_11", UNKNOWN] as const;
export const RELATIONSHIPS = ["client", "former_client", "opposing_party", "opposing_advocate", "other"] as const;
export const COURT_CASE_FOR_FEES = ["yes", "no", UNKNOWN] as const;
export const CIVIL_SUIT_STATUSES = ["pending", "withdrawn", "decided", UNKNOWN] as const;
export const CORRESPONDENCE = ["enclosed", "not_enclosed"] as const;
