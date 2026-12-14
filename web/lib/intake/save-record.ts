// What a saved complaint record holds, and the checks before it can be saved. The checks are the
// ones save.ts already makes (consent, required answers, read-back confirmed) plus the declaration:
// a tick and a date, no drawn signature. The ID number is encrypted here and never stays in the
// form that is stored.
import { encryptWithEnv } from "./id-cipher";
import { saveBlocks } from "./save";
import type { SaveBlock } from "./save";
import { UNKNOWN } from "./fields";
import { parseIsoDate } from "./schema";
import type { HelpForm } from "./schema";
import { costsSuitFlag, screenRespondent } from "../rules";
import type { RespondentType } from "../rules/types";

export type SaveBlockReason = SaveBlock | "no_declaration";

export interface SavedRow {
  name: string;
  phone: string | null;
  county: string | null;
  language: "en" | "sw";
  actingForOther: boolean;
  idEncrypted: string | null;
  respondentName: string | null;
  /** Who the complaint is against: the person's answer. Defaults to an advocate when no answer was recorded. */
  respondentType?: RespondentType;
  /** screenRespondent's flags for that type, stored with the case (set once). Never a route. */
  screeningFlags?: string[];
  /** The record without the ID number (encrypted above) and without the read-back key. */
  form: Record<string, string | number | boolean>;
}

export type PrepareResult =
  | { ok: true; row: SavedRow }
  | { ok: false; blocks: SaveBlockReason[] }
  | { ok: false; why: "not_configured" };

const usable = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" && value !== UNKNOWN ? value.trim() : null;

/** "First Other Surname" from the complainant's names, skipping anything not given. */
export function complainantName(form: HelpForm): string {
  return [form.s1_1a_first_name, form.s1_1a_other_name, form.s1_1a_surname]
    .map(usable)
    .filter((part): part is string => part !== null)
    .join(" ");
}

function advocateName(form: HelpForm): string | null {
  const name = [form.s8_advocate_first_name, form.s8_advocate_other_name, form.s8_advocate_surname]
    .map(usable)
    .filter((part): part is string => part !== null)
    .join(" ");
  return name === "" ? null : name;
}

/** Checks the record and prepares the row to store. Nothing is written here. */
export function prepareRecord(
  form: HelpForm,
  confirmedKey: string | null,
  lang: "en" | "sw",
  env: Record<string, string | undefined> = process.env,
): PrepareResult {
  const blocks: SaveBlockReason[] = [...saveBlocks(form, confirmedKey)];
  const declared = form.decl_signed === true && typeof form.decl_date === "string" && parseIsoDate(form.decl_date) !== null;
  if (!declared) blocks.push("no_declaration");
  // "I do not know" does not block the save (every submission creates a case, R01): the default is used and an officer checks it.
  const answer = form.app_respondent_type;
  if (blocks.length > 0) return { ok: false, blocks };
  // No answer, or "I do not know": the case is an advocate complaint, as before. An officer checks it.
  const respondentType: RespondentType = typeof answer === "string" && answer !== UNKNOWN ? (answer as RespondentType) : "advocate";
  const screening = screenRespondent({ type: respondentType, onRoll: null, linkedToFirm: false, practisingCertificateCurrent: null });
  // R23: the answer to question 11(i) and its start date are already in the record. A "yes" is flagged for the officer.
  // "No", no answer and "I do not know" give no flag. The complaint is still received either way (R01). A start date that
  // is not a valid date is left out, and the flag is still raised.
  const suedAnswer = form.s11i_court_case_for_fees;
  const startDate = form.s11i_proceedings_start_date;
  const costsSuit = costsSuitFlag({
    advocateSuedForCosts: suedAnswer === "yes" || suedAnswer === "no" ? suedAnswer : "unknown",
    proceedingsStartedOn: typeof startDate === "string" && parseIsoDate(startDate) !== null ? startDate : null,
  });

  const idNumber = usable(form.s1_1c_id_number);
  let idEncrypted: string | null = null;
  if (idNumber !== null) {
    const encrypted = encryptWithEnv(idNumber, env);
    if (!encrypted.ok) {
      console.error("intake save refused: INTAKE_ID_KEY is missing or not a 32-byte base64 key");
      return { ok: false, why: "not_configured" };
    }
    idEncrypted = encrypted.hex;
  }

  const kept: SavedRow["form"] = {};
  for (const [id, value] of Object.entries(form)) {
    if (id === "s1_1c_id_number" || value === undefined) continue;
    kept[id] = value as string | number | boolean;
  }
  return {
    ok: true,
    row: {
      name: complainantName(form),
      phone: usable(form.s4_phone_mobile),
      county: usable(form.s3_county),
      language: lang,
      actingForOther: form.s6_on_behalf === true,
      // An ID given as "unknown" is not stored: the column stays empty.
      idEncrypted,
      respondentName: advocateName(form),
      respondentType,
      screeningFlags: [...screening.flags, ...costsSuit.flags],
      form: kept,
    },
  };
}
