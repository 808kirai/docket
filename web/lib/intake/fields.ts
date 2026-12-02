// Every Help Form field id, in one place. Mapping to the official form (and its labels) is one edit
// here. Layout is to be checked against the official form once the user supplies it.
export const FIELD_IDS = [
  "complainant_name",
  "complainant_phone",
  "complainant_id_number",
  "acting_for_other",
  "authorisation_letter",
  "advocate_name",
  "advocate_firm",
  "respondent_type",
  "events_date",
  "amount_cents",
  "civil_suit_filed",
  "civil_suit_case_number",
  "civil_suit_status",
  "summary",
] as const;
export type FieldId = (typeof FIELD_IDS)[number];

/** Values a field may hold. "unknown" is how a person says they do not know; a blank is not filled. */
export const UNKNOWN = "unknown" as const;

export const CIVIL_SUIT_STATUSES = ["pending", "withdrawn", "decided", UNKNOWN] as const;
export const RESPONDENT_TYPES = ["advocate", "firm", "other"] as const;
