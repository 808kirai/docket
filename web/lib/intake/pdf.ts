// The working-copy PDF of a complaint record. The record goes to the document service
// (docsvc /help-form/pdf) over HTTPS with the shared secret; nothing is stored, and the PDF bytes
// are returned to the person who asked. Failures are returned as a stable code, never as text
// from the record.
import { formS7a } from "./schema";
import type { HelpForm } from "./schema";
import { FIELD_TYPE } from "./fields";
import type { FieldId } from "./fields";

export const PDF_TIMEOUT_MS = 30_000;

export type PdfResult = { ok: true; bytes: ArrayBuffer } | { ok: false; why: "not_configured" | "unavailable" };

/** The record as the document service takes it: known field ids only, with money in integer cents.
 *  The 7(a) pair of app questions is joined into the form field. Unknown and undefined are kept as
 *  the person left them. */
export function pdfPayload(form: HelpForm): Partial<Record<FieldId, string | number | boolean>> {
  const out: Partial<Record<FieldId, string | number | boolean>> = {};
  for (const [id, value] of Object.entries(form) as [FieldId, string | number | boolean | undefined][]) {
    // App-only answers (app_...) are not printed on the form; 7(a) is joined below.
    if (value !== undefined && id in FIELD_TYPE && !id.startsWith("app_")) out[id] = value;
  }
  const s7a = formS7a(form);
  if (s7a !== undefined) out.s7a_other_person_name_address = s7a;
  return out;
}

export async function buildHelpFormPdf(
  form: HelpForm,
  deps: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch } = {},
): Promise<PdfResult> {
  const env = deps.env ?? process.env;
  const base = env.DOCSVC_URL;
  const secret = env.DOCSVC_SHARED_SECRET;
  if (!base || !secret) return { ok: false, why: "not_configured" };
  const doFetch = deps.fetchImpl ?? fetch;
  try {
    const res = await doFetch(`${base.replace(/\/$/, "")}/help-form/pdf`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-docsvc-secret": secret },
      body: JSON.stringify(pdfPayload(form)),
      signal: AbortSignal.timeout(PDF_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, why: "unavailable" };
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength < 5 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") {
      return { ok: false, why: "unavailable" };
    }
    return { ok: true, bytes };
  } catch {
    return { ok: false, why: "unavailable" };
  }
}
