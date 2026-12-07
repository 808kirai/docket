// Saves a checked record in one call: create_case (db/migrations/0015) creates the complainant (ID number
// already encrypted), the case with its first event, and the record, all in one transaction. A failure
// leaves none of them. Server only. Errors are codes: nothing from the record or the response is returned
// or logged.
import type { SavedRow } from "./save-record";

export const SAVE_TIMEOUT_MS = 30_000;

export type StoreResult =
  | { ok: true; fileRef: string; trackingPin: string }
  | { ok: false; why: "not_configured" | "unavailable" };

export async function saveRecord(
  row: SavedRow,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<StoreResult> {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { ok: false, why: "not_configured" };
  try {
    const res = await fetchImpl(`${url.replace(/\/$/, "")}/rest/v1/rpc/create_case`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_respondent_type: "advocate",
        p_language: row.language,
        p_channel: "web",
        p_respondent_name: row.respondentName,
        p_help_form: row.form,
        p_complainant: {
          name: row.name,
          phone: row.phone,
          county: row.county,
          acting_for_other: row.actingForOther,
          id_number_encrypted: row.idEncrypted,
        },
      }),
      signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, why: "unavailable" };
    const body = (await res.json()) as { file_ref?: string; tracking_pin?: string } | null;
    if (!body?.file_ref || !body.tracking_pin) return { ok: false, why: "unavailable" };
    return { ok: true, fileRef: body.file_ref, trackingPin: body.tracking_pin };
  } catch {
    return { ok: false, why: "unavailable" };
  }
}
