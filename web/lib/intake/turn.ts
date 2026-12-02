// One turn of the intake chat: the person's text goes through redaction and callLlm, and comes back
// as a reply plus suggested text values. The model never sets amounts, dates, status or outcomes;
// those are typed by the person and parsed here. Anything the schema rejects is dropped.
import { z } from "zod";
import { callLlm } from "../llm";
import type { LlmDeps } from "../llm";
import { FIELD_IDS } from "./fields";
import type { FieldId } from "./fields";
import { missingFields } from "./schema";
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
