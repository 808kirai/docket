// Saves a checked record: the complainant row (ID number encrypted), then create_case with the record
// (db/migrations/0013), which writes the case, its first event and the record in one transaction.
// Two calls, so a failure between them can leave a complainant row with no case. The complainant holds
// no case and no record in that case; the gap is named in the PR and is not hidden.
// Server only. Errors are codes: nothing from the record or the response is returned or logged.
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
  const base = `${url.replace(/\/$/, "")}/rest/v1`;
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  const call = async (path: string, body: unknown, prefer?: string): Promise<unknown> => {
    const res = await fetchImpl(`${base}/${path}`, {
      method: "POST",
      headers: prefer ? { ...headers, Prefer: prefer } : headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`save: ${path} failed`);
    const text = await res.text();
    return text === "" ? null : JSON.parse(text);
  };

  try {
    const inserted = (await call(
      "complainants",
      {
        name: row.name,
        phone: row.phone,
        county: row.county,
        language: row.language,
        acting_for_other: row.actingForOther,
        id_number_encrypted: row.idEncrypted,
      },
      "return=representation",
    )) as { id: string }[] | null;
    const complainantId = inserted?.[0]?.id;
    if (!complainantId) return { ok: false, why: "unavailable" };

    const created = (await call("rpc/create_case", {
      p_complainant_id: complainantId,
      p_language: row.language,
      p_channel: "web",
      p_respondent_type: "advocate",
      p_respondent_name: row.respondentName,
      p_help_form: row.form,
    })) as { file_ref?: string; tracking_pin?: string } | { file_ref?: string; tracking_pin?: string }[] | null;
    const result = Array.isArray(created) ? created[0] : created;
    if (!result?.file_ref || !result.tracking_pin) return { ok: false, why: "unavailable" };
    return { ok: true, fileRef: result.file_ref, trackingPin: result.tracking_pin };
  } catch {
    return { ok: false, why: "unavailable" };
  }
}
