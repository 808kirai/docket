// One turn of the intake chat: the person's text goes through redaction and callLlm, and comes back
// as a reply plus suggested text values. The model never sets amounts, dates, status or outcomes;
// those are typed by the person and parsed here. Anything the schema rejects is dropped.
import { z } from "zod";
import { callLlm } from "../llm";
import type { LlmDeps } from "../llm";
import { FIELD_IDS } from "./fields";
import type { FieldId } from "./fields";
import { missingFields } from "./schema";
import type { Party } from "../redact";
import type { HelpForm } from "./schema";

export const TURN_PROMPT_VERSION = "intake-turn-1";

// Only plain text fields can be suggested by the model. Amounts, dates and yes/no answers are asked
// for and typed by the person, then checked by the schema.
const SUGGESTABLE: readonly FieldId[] = [
  "s1_1a_surname", "s1_1a_first_name", "s8_advocate_surname", "s8_advocate_first_name", "s8a_firm_name", "s22_complaint",
];

const fieldId = z.string().refine((id): id is FieldId => (FIELD_IDS as readonly string[]).includes(id), "not a field");

export const turnSchema = z.object({
  reply: z.string().min(1).max(600),
  next_field: fieldId.nullable(),
  suggestions: z
    .array(z.object({ field: fieldId, value: z.string().trim().min(1).max(500) }))
    .max(5),
});
export type TurnAnswer = z.infer<typeof turnSchema>;

const INSTRUCTIONS = [
  "You help a person file a complaint with the Advocates Complaints Commission, in English, Kiswahili or Sheng.",
  "Reply in the language the person used (Sheng gets Kiswahili or English).",
  "Ask one question at a time. Name the field you are asking about in next_field, or null when done.",
  "Suggest text values only for the fields listed as suggestable in the suggestions. Copy names exactly as the person wrote them.",
  "Never work out money, dates or outcomes. Never say a complaint is rejected or too old.",
].join("\n");

/** The people the form already names, from the Help Form fields (never from the model). Complainant
 *  names come from section 1; advocate names from section 8 and 12(a). Unknown is skipped. */
export function partiesOf(form: HelpForm): Party[] {
  const names = (...parts: unknown[]) =>
    parts.filter((p): p is string => typeof p === "string" && p !== "unknown" && p.trim() !== "").join(" ").trim();
  const parties: Party[] = [];
  const complainant = names(form.s1_1a_first_name, form.s1_1a_other_name, form.s1_1a_surname);
  if (complainant) parties.push({ role: "COMPLAINANT", names: [complainant] });
  // 7(a) is asked as two app fields, so only the name goes in; the address words are not names.
  const otherName = typeof form.app_s7a_name === "string" && form.app_s7a_name !== "unknown" ? form.app_s7a_name : "";
  if (otherName) parties.push({ role: "COMPLAINANT", names: [otherName] });
  const advocate = names(form.s8_advocate_first_name, form.s8_advocate_other_name, form.s8_advocate_surname);
  if (advocate) parties.push({ role: "ADVOCATE", names: [advocate] });
  const newAdvocate = typeof form.s12a_new_name === "string" && form.s12a_new_name !== "unknown" ? form.s12a_new_name : "";
  if (newAdvocate) parties.push({ role: "ADVOCATE", names: [newAdvocate] });
  return parties;
}

export interface TurnInput {
  scope: string;
  form: HelpForm;
  personText: string;
}

export interface TurnOutput {
  reply: string;
  nextField: FieldId | null;
  /** Suggested values for the form. Not saved until the person confirms them at read-back. */
  suggestions: { field: FieldId; value: string }[];
  /** Fields still open after this turn, from the record's own rules. */
  missing: FieldId[];
}

export async function intakeTurn(input: TurnInput, deps: LlmDeps = {}): Promise<
  { ok: true; output: TurnOutput } | { ok: false; why: string }
> {
  const result = await callLlm(
    {
      instructions: `${INSTRUCTIONS}\nSuggestable fields: ${SUGGESTABLE.join(", ")}.`,
      documents: [{ label: "person-text", text: input.personText }],
      schema: turnSchema,
      scope: input.scope,
      promptVersion: TURN_PROMPT_VERSION,
      // The people the form already names: every part of their names is redacted, in any case.
      parties: partiesOf(input.form),
    },
    deps,
  );
  if (!result.ok) return { ok: false, why: result.why };

  const suggestions = result.data.suggestions.filter((s) => SUGGESTABLE.includes(s.field));
  return {
    ok: true,
    output: {
      reply: result.data.reply,
      nextField: result.data.next_field,
      suggestions,
      missing: missingFields(input.form),
    },
  };
}
