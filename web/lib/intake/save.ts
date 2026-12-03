// The save step. A record is saved only when the person has consented (exactly true), every
// required field is answered, and they confirmed the read-back lines as they now stand.
import { missingFields } from "./schema";
import type { HelpForm } from "./schema";
import { isConfirmed } from "./readback";

export type SaveBlock = "no_consent" | "missing_fields" | "not_confirmed";

/** Why the record cannot be saved yet. An empty list means it can. */
export function saveBlocks(form: HelpForm, confirmedKey: string | null): SaveBlock[] {
  const blocks: SaveBlock[] = [];
  // Consent is checked as exactly true. "false" or an unanswered consent never passes.
  if (form.app_consent_given !== true) blocks.push("no_consent");
  if (missingFields(form).length > 0) blocks.push("missing_fields");
  if (!isConfirmed(form, confirmedKey)) blocks.push("not_confirmed");
  return blocks;
}
