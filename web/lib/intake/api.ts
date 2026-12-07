// Request handling shared by the intake routes. Bodies are read with a size limit and checked by
// zod before anything else looks at them. Errors are stable codes, never the text the person typed.
import { z } from "zod";
import { helpFormSchema } from "./schema";

export const MAX_BODY_BYTES = 64 * 1024;

export const turnRequestSchema = z.object({
  /** The intake session. Part of the LLM cache key, so answers never cross sessions. */
  scope: z.string().min(1).max(64),
  personText: z.string().trim().min(1).max(2000),
  form: helpFormSchema,
});

export const pdfRequestSchema = helpFormSchema;

export type ReadResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

/** Reads the body as JSON, refusing anything over the limit or not JSON. */
export async function readJson(request: Request): Promise<ReadResult> {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { ok: false, status: 413 };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400 };
  }
}
