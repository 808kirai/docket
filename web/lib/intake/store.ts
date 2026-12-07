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
  const base = `${url.replace(/\/$/, "")}/rest/v1`;
  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  try {
    const res = await fetchImpl(`${base}/rpc/create_case`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_respondent_type: row.respondentType ?? "advocate",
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
    const body = (await res.json()) as { case_id?: string; file_ref?: string; tracking_pin?: string } | null;
    if (!body?.file_ref || !body.tracking_pin) return { ok: false, why: "unavailable" };
    // The screening flags, set once on the case (0016). A failed write is retried once; if it still fails the
    // case is saved without them, and the gap is named in the PR. Nothing from the case is returned or logged.
    if (row.screeningFlags !== undefined && body.case_id) {
      await storeScreening(base, headers, body.case_id, row.screeningFlags, fetchImpl);
    }
    return { ok: true, fileRef: body.file_ref, trackingPin: body.tracking_pin };
  } catch {
    return { ok: false, why: "unavailable" };
  }
}

/** Writes the screening flags on the case, once. One retry; a second failure is not raised (the case
 *  exists already, so a retry of the whole save would make a second case). Returns whether it was stored. */
export async function storeScreening(
  base: string,
  headers: Record<string, string>,
  caseId: string,
  flags: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const attempt = async (): Promise<boolean> => {
    const res = await fetchImpl(`${base}/cases?id=eq.${encodeURIComponent(caseId)}`, {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({ screening_flags: [...flags] }),
      signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
    });
    return res.ok;
  };
  try {
    if (await attempt()) return true;
    return await attempt();
  } catch {
    return false;
  }
}
